import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { rspack } from '@rspack/core'
import { micromark } from 'micromark'

const pages = ['terms', 'privacy', 'license'] as const
const locales = ['zh-CN', 'en-US'] as const

// Render at build time so reading a policy never starts the app, vault or model connections.
export function legalPages(root: string) {
  const license = readFileSync(join(root, 'LICENSE'), 'utf8')
  return locales.flatMap((locale) => {
    const zh = locale === 'zh-CN'
    const other = zh ? 'en-US' : 'zh-CN'
    const labels = zh
      ? { terms: '用户协议', privacy: '隐私政策', license: 'MIT 开源许可证' }
      : { terms: 'User Agreement', privacy: 'Privacy Policy', license: 'MIT License' }
    return pages.map((page) => {
      const source = readFileSync(join(root, 'legal', locale, page + '.md'), 'utf8')
      let article = micromark(source)
        .replace(/href="\.\/(terms|privacy|license)\.md"/g, 'href="./$1.html"')
        .replace('href="../../LICENSE"', 'href="#original"')
      if (page === 'license') {
        const heading = zh ? 'MIT 许可原文与版权声明' : 'Original MIT License and copyright notices'
        article +=
          '<h2 id="original">' +
          heading +
          '</h2>' +
          micromark('~~~\n' + license.trimEnd() + '\n~~~')
      }
      const contents: string[] = []
      article = article.replace(/<h2>(.*?)<\/h2>/g, (_, heading: string) => {
        const id = 'section-' + (contents.length + 1)
        contents.push(`<a href="#${id}">${heading}</a>`)
        return `<h2 id="${id}">${heading}</h2>`
      })
      const menu = pages
        .map(
          (name) =>
            `<a href="./${name}.html"${name === page ? ' aria-current="page"' : ''}>${labels[name]}</a>`
        )
        .join('')
      const toc =
        page === 'license'
          ? ''
          : `<details><summary>${zh ? '目录' : 'Contents'}</summary>${contents.join('')}</details>`
      return new rspack.HtmlRspackPlugin({
        filename: `static/legal/${locale}/${page}.html`,
        inject: false,
        templateContent: `<!doctype html>
<html lang="${locale}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <title>${labels[page]} · Haohanyh Harness</title>
  <link rel="icon" href="data:,">
  <link rel="stylesheet" href="../reader.css">
  <script>
    try {
      const theme = localStorage.getItem('haohanyh-harness:theme-preference')
      if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
    } catch {}
  </script>
</head>
<body id="top">
  <header>
    <nav aria-label="${zh ? '服务协议' : 'Terms &amp; Privacy'}">${menu}</nav>
    <a lang="${other}" hreflang="${other}" href="../${other}/${page}.html">${zh ? 'English' : '简体中文'}</a>
  </header>
  <main class="${page}">${article.replace('<h2 id="section-1">', toc + '<h2 id="section-1">')}</main>
  <footer><span>Haohanyh Harness</span><a href="#top">${zh ? '回到顶部' : 'Back to top'} ↑</a></footer>
</body>
</html>`,
      })
    })
  })
}
