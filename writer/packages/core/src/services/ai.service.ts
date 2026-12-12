const DEFAULT_OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1'
/** WRITR_AI_BASE_URL lets tests and self-hosted gateways point at an OpenAI-compatible endpoint. */
const openRouterBaseUrl = (): string =>
  (typeof process !== 'undefined' && process.env?.WRITR_AI_BASE_URL?.trim()) || DEFAULT_OPENROUTER_BASE_URL
const OPENROUTER_TIMEOUT_MS = 90_000
const OPENROUTER_MAX_RETRIES = 2
const OPENROUTER_MAX_OUTPUT_TOKENS = 1024

export interface AiModelInfo {
  id: string
  name: string
}

export interface GenerateWithAiParams {
  model: string
  prompt: string
  content: string
  apiKey?: string
}

const fallbackFreeModels: AiModelInfo[] = [
  { id: 'meta-llama/llama-3.1-8b-instruct:free', name: 'Llama 3.1 8B Instruct (Free)' },
  { id: 'mistralai/mistral-7b-instruct:free', name: 'Mistral 7B Instruct (Free)' },
  { id: 'google/gemma-2-9b-it:free', name: 'Gemma 2 9B IT (Free)' }
]

export const listFreeAiModels = async (apiKey?: string): Promise<AiModelInfo[]> => {
  try {
    const response = await fetch(`${openRouterBaseUrl()}/models`, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: apiKey?.trim() ? `Bearer ${apiKey.trim()}` : '',
        'HTTP-Referer': 'https://github.com/writr-app/writr',
        'X-Title': 'Writer App'
      }
    })
    if (!response.ok) return fallbackFreeModels

    const payload = (await response.json()) as {
      data?: Array<{ id: string; name?: string }>
    }

    const freeModels = (payload.data ?? [])
      .filter((model) => model.id && model.id.endsWith(':free'))
      .map((model) => ({
        id: model.id,
        name: model.name || model.id
      }))
      .sort((a, b) => a.name.localeCompare(b.name))

    return freeModels.length > 0 ? freeModels : fallbackFreeModels
  } catch {
    return fallbackFreeModels
  }
}

export const generateWithAi = async ({
  model,
  prompt,
  content,
  apiKey
}: GenerateWithAiParams): Promise<{ text: string } | { error: string }> => {
  try {
    const trimmedKey = apiKey?.trim() || ''
    if (!trimmedKey) return { error: 'OpenRouter API key is required to generate text.' }

    const finalPrompt = prompt.trim()
    if (!finalPrompt) return { error: 'Prompt cannot be empty.' }

    const safeModel = model?.trim()
    if (!safeModel) return { error: 'Model is required.' }

    const requestBody = {
      model: safeModel,
      temperature: 0.7,
      max_tokens: OPENROUTER_MAX_OUTPUT_TOKENS,
      messages: [
        {
          role: 'system' as const,
          content:
            'You are a writing assistant. Return only polished markdown text based on the instruction. If provided context is truncated, do your best with what you have.'
        },
        {
          role: 'user' as const,
          content: `Instruction:\n${finalPrompt}\n\nCurrent content:\n${content || '(empty)'}`
        }
      ]
    }

    let lastError: { status: number; message: string } | null = null
    let okResponse: Response | null = null

    for (let attempt = 0; attempt <= OPENROUTER_MAX_RETRIES; attempt++) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), OPENROUTER_TIMEOUT_MS)

      let response: Response | null = null
      try {
        response = await fetch(`${openRouterBaseUrl()}/chat/completions`, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${trimmedKey}`,
            'HTTP-Referer': 'https://github.com/writr-app/writr',
            'X-Title': 'Writer App'
          },
          body: JSON.stringify(requestBody)
        })
      } catch (e) {
        const err = e as Error
        lastError = {
          status: 0,
          message: err?.name === 'AbortError' ? 'Request timed out.' : err?.message || String(e)
        }
      } finally {
        clearTimeout(timer)
      }

      if (!response) {
        if (attempt < OPENROUTER_MAX_RETRIES) {
          await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)))
          continue
        }
        return { error: `AI request failed: ${lastError?.message || 'Unknown error'}` }
      }

      if (!response.ok) {
        const text = await response.text().catch(() => '')
        let msg = text
        try {
          const parsed = JSON.parse(text) as { error?: { message?: string } }
          if (parsed?.error?.message) msg = parsed.error.message
        } catch {
          // ignore invalid JSON
        }
        const shortMsg = msg.trim().length > 500 ? `${msg.trim().slice(0, 500)}…` : msg.trim()
        lastError = { status: response.status, message: shortMsg }

        if ((response.status >= 500 || response.status === 429) && attempt < OPENROUTER_MAX_RETRIES) {
          await new Promise((r) => setTimeout(r, 500 * Math.pow(2, attempt)))
          continue
        }

        if (response.status === 401 || response.status === 403) {
          return { error: 'AI request failed: Invalid or unauthorized OpenRouter API key.' }
        }
        if (response.status === 429) {
          return { error: 'AI request failed: Rate limited. Please wait a bit and try again.' }
        }
        if (response.status === 413) {
          return {
            error: 'AI request failed: Prompt/context is too large. Try fewer files or shorter notes.'
          }
        }
        if (response.status >= 500) {
          return {
            error: `AI request failed: Provider error (${response.status}). Please retry or switch models.`
          }
        }
        return { error: `AI request failed: ${response.status} ${shortMsg}` }
      }

      okResponse = response
      break
    }

    if (!okResponse) {
      return { error: `AI request failed: ${lastError?.message || 'Unknown error'}` }
    }

    const payload = (await okResponse.json()) as {
      choices?: Array<{ message?: { content?: string } }>
    }
    const text = payload.choices?.[0]?.message?.content?.trim()
    if (!text) return { error: 'AI returned an empty response.' }
    return { text }
  } catch {
    return { error: 'AI generation failed. Please try again.' }
  }
}

export const streamWithAi = async (
  params: GenerateWithAiParams,
  onChunk: (chunk: string) => void,
  onDone: () => void,
  onError: (error: string) => void,
  signal: AbortSignal
): Promise<void> => {
  try {
    const trimmedKey = params.apiKey?.trim() || ''
    if (!trimmedKey) {
      onError('OpenRouter API key is required to generate text.')
      return
    }
    const finalPrompt = params.prompt.trim()
    if (!finalPrompt) {
      onError('Prompt cannot be empty.')
      return
    }
    const safeModel = params.model?.trim()
    if (!safeModel) {
      onError('Model is required.')
      return
    }

    const response = await fetch(`${openRouterBaseUrl()}/chat/completions`, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${trimmedKey}`,
        'HTTP-Referer': 'https://github.com/writr-app/writr',
        'X-Title': 'Writer App'
      },
      body: JSON.stringify({
        model: safeModel,
        temperature: 0.7,
        max_tokens: OPENROUTER_MAX_OUTPUT_TOKENS,
        stream: true,
        messages: [
          {
            role: 'system' as const,
            content:
              'You are a writing assistant. Return only polished markdown text based on the instruction. If provided context is truncated, do your best with what you have. Do not output conversational filler.'
          },
          {
            role: 'user' as const,
            content: `Instruction:\n${finalPrompt}\n\nCurrent content:\n${params.content || '(empty)'}`
          }
        ]
      })
    })

    if (!response.ok) {
      const text = await response.text().catch(() => '')
      let msg = text
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } }
        if (parsed.error?.message) msg = parsed.error.message
      } catch {
        // ignore
      }
      onError(`AI request failed: ${response.status} ${msg}`)
      return
    }

    if (!response.body) {
      onError('No response body from AI provider.')
      return
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      let newlineIdx: number
      while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newlineIdx).trim()
        buffer = buffer.slice(newlineIdx + 1)

        if (line.startsWith('data: ')) {
          const data = line.slice(6)
          if (data === '[DONE]') {
            onDone()
            return
          }
          try {
            const parsed = JSON.parse(data) as {
              choices?: Array<{ delta?: { content?: string } }>
            }
            const chunk = parsed.choices?.[0]?.delta?.content
            if (chunk) onChunk(chunk)
          } catch {
            // ignore malformed SSE chunk
          }
        }
      }
    }

    onDone()
  } catch (error) {
    if ((error as Error).name === 'AbortError') {
      onDone()
    } else {
      onError(`AI generation failed: ${(error as Error).message}`)
    }
  }
}
