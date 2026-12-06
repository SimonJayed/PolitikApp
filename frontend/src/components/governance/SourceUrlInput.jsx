export function isSourceUrl(value) {
  if (!/^https?:\/\//i.test(value.trim())) return false
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
  } catch {
    return false
  }
}

export default function SourceUrlInput({ value, onChange }) {
  return <label className="source-url-input-container">
    Primary source URL
    <input name="sourceUrl" required type="url" maxLength={2048} value={value} onChange={onChange} placeholder="https://example.com/document" />
    {value && !isSourceUrl(value) && <span role="alert">Enter a complete HTTP or HTTPS source URL without credentials.</span>}
    <small>Links from any website are accepted. Verify the source before publishing this record.</small>
  </label>
}

