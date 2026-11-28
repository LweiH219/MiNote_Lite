export function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function unescapeXml(str: string): string {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

export function parseExtraInfo(extraInfoRaw?: string): { title: string; hasMindMap: boolean } {
  if (!extraInfoRaw) return { title: '', hasMindMap: false }
  try {
    const parsed = JSON.parse(extraInfoRaw) as Record<string, unknown>
    return {
      title: typeof parsed.title === 'string' ? parsed.title : '',
      hasMindMap: Boolean(parsed.mind_content || parsed.note_content_type === 'mind')
    }
  } catch {
    return { title: '', hasMindMap: false }
  }
}

function stripInlineTags(input: string): string {
  return input
    .replace(/<img\b[^>]*\/?>/gi, '[图片]')
    .replace(/<sound\b[^>]*\/?>/gi, '[语音]')
    .replace(/<\/?(?:b|i|u|delete|background|size|font|center|right|quote|div|p|span|br)\b[^>]*>/gi, '')
}

export function parseMiNoteXmlToPlain(
  xmlRaw: string,
  extraInfoRaw?: string
): {
  content: string
  snippet: string
  hasRichMedia: boolean
} {
  const { hasMindMap } = parseExtraInfo(extraInfoRaw)
  if (!xmlRaw) {
    return { content: '', snippet: '', hasRichMedia: hasMindMap }
  }

  const hasRichMedia =
    hasMindMap ||
    /<img\b/i.test(xmlRaw) ||
    /<sound\b/i.test(xmlRaw) ||
    /☺\s*[a-zA-Z0-9._-]+/.test(xmlRaw)

  const normalized = xmlRaw.replace(/<new-format\s*\/>/gi, '').replace(/\r\n/g, '\n')

  const lines = normalized.split('\n').map((rawLine) => {
    const line = rawLine.trim()
    if (!line) return ''

    const checkboxMatch = line.match(/<input\b[^>]*type=["']checkbox["'][^>]*\/?>(.*)/i)
    if (checkboxMatch) {
      const isChecked = /checked=["']true["']/i.test(line)
      const rest = stripInlineTags(checkboxMatch[1] || '')
      return `- [${isChecked ? 'x' : ' '}] ${unescapeXml(rest).trim()}`
    }

    const textMatch = line.match(/<text\b[^>]*>([\s\S]*?)<\/text>/i)
    if (textMatch) {
      return unescapeXml(stripInlineTags(textMatch[1]))
    }

    if (/<img\b/i.test(line)) return '[图片附件]'
    if (/<sound\b/i.test(line)) return '[语音附件]'

    return unescapeXml(stripInlineTags(line))
  })

  const content = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
  const snippet = content.replace(/\s+/g, ' ').slice(0, 80)
  return { content, snippet, hasRichMedia }
}

export function serializePlainToMiNoteXml(plain: string): string {
  const lines = (plain || '').replace(/\r\n/g, '\n').split('\n')
  return lines
    .map((line) => {
      const todoMatch = line.match(/^\s*-\s*\[([xX ])\]\s*(.*)$/)
      if (todoMatch) {
        const checked = todoMatch[1].toLowerCase() === 'x'
        const body = escapeXml(todoMatch[2])
        return checked
          ? `<input type="checkbox" indent="1" checked="true" />${body}`
          : `<input type="checkbox" indent="1" />${body}`
      }
      return `<text indent="1">${escapeXml(line)}</text>`
    })
    .join('\n')
}
