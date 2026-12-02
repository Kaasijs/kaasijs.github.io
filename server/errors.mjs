// Errors that know which HTTP status and error code they become. The message is only ever the code: exec and network errors
// can name the host, the user or the key path, so they are never passed on.
export class HttpError extends Error {
  constructor(status, code, headers, detail) {
    super(code)
    this.status = status
    this.code = code
    this.headers = headers
    this.detail = detail // extra facts for the answer's body, like { of: 'IMG_0001' }
  }
}

// Trouble talking to the Storage Box, or a write refused because WRITE_TO_BOX is off.
const STATUS = { not_found: 404, unsafe_name: 400, storage_failed: 502 } // anything else (unreachable, timeout, read_only) is 503
export class StorageError extends HttpError {
  constructor(code, hint) {
    super(STATUS[code] ?? 503, code)
    if (hint) this.hint = hint // why, in plain words for whoever runs the server; never ssh's own text
  }
}
