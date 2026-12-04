declare module 'sloc' {
  interface Stats {
    total: number
    source: number
    comment: number
    empty: number
  }
  const sloc: ((code: string, language: string) => Stats) & { extensions: string[] }
  export default sloc
}
