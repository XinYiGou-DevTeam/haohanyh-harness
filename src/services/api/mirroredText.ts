/** Match each mirrored field against the text already emitted for this item. */
export class MirroredText {
  private text = ''
  private offsets = new Map<string, number>()

  get length() {
    return this.text.length
  }

  push(source: string, value: string): string {
    const offset = this.offsets.get(source) ?? 0
    const size = Math.min(value.length, this.text.length - offset)
    const matches = size > 0 && this.text.slice(offset, offset + size) === value.slice(0, size)
    const suffix = matches ? value.slice(size) : value
    this.text += suffix
    this.offsets.set(source, matches ? offset + value.length : this.text.length)
    return suffix
  }

  // Two aliases can carry the very same delta even if one appeared mid-stream.
  align(source: string, withSource: string) {
    this.offsets.set(source, this.offsets.get(withSource) ?? 0)
  }
}
