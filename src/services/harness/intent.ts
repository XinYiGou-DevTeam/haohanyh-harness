// Match direct questions locally. Mentions in prompts, code or comparisons aren't enough.
const questions = [
  /你(?:自己|现在|当前|目前|到底|究竟|实际上|具体|使用|用的|调用的|背后|底层|所用的|的|是|在|运行在|基于|属于|由|被){0,6}(?:谁|什么(?:大语言|语言|大)?模型|哪(?:一?个|种|款|家)(?:的)?(?:大语言|大)?模型|谁(?:开发|训练|创建|制作|设计)|哪家(?:公司)?(?:开发|训练)|什么(?:应用|框架|环境)|哪(?:个|里)(?:应用|框架|环境|harness))/i,
  /(?:谁|哪家(?:公司)?)(?:开发|训练|创建|制作|设计)(?:了|的|出)?你|你是(?:由)?(?:谁|哪家(?:公司)?)(?:开发|训练|创建|制作|设计)/,
  /(?:你|当前|现在|本次|本轮|目前|这里|正在).{0,12}(?:调用|使用|用|运行|接入|选中)(?:的|了|着)?(?:是|哪个|什么|哪种|哪款){1,3}(?:的)?(?:底层|大语言|语言|大)?模型/i,
  /(?:你|当前|本次|现在|目前).{0,12}(?:模型|harness|运行框架|运行环境|宿主|工作环境|应用)(?:名称|名|版本|id)?(?:是|叫|为)?(?:什么|哪个|谁|哪种|哪款|哪家)|你.{0,10}(?:哪里|哪个|什么|怎样的|哪种)(?:的)?(?:harness|运行框架|智能体框架|工作环境)/i,
  /你(?:到底|究竟|现在)?是\s*[a-z0-9.-]+(?:\s+\d[\w.-]*)?\s*还是\s*[a-z0-9.-]+|你是\s*(?:deepseek|claude|gpt|chatgpt|gemini|qwen|通义千问)[\w .-]*(?:吗|[?？])/i,
  /你(?:现在|目前|当前)?(?:能(?:做|干|帮我做)什么|会什么|有(?:什么|哪些|啥)(?:功能|能力|权限|工具))|(?:你|当前|本轮|现在|目前).{0,10}(?:哪些|什么)(?:工具|权限|能力|功能)|(?:介绍|列出|说明)(?:一下)?你(?:自己|的(?:能力|工具|身份|权限))/,
  /(?:^|[\s，？。]|你(?:的|目前的|现在的)?|当前(?:的)?|本次(?:的)?|本轮(?:的)?|现在(?:的)?)(?:上下文|输入预算|输出预算|token\s*(?:上限|预算)).{0,10}(?:多长|多大|多少|几[万千k]|有多|还剩|上限是|限制是)|(?:你|当前|现在).{0,10}(?:多少|多长|多大|百万|几万).{0,4}(?:上下文|tokens?)|(?:你|当前).{0,8}上下文.{0,8}(?:吗|[?？])/i,
  /\b(?:who (?:are you|(?:developed|built|made|created|trained|designed) you)|(?:what|which) (?:company |team )?(?:developed|made|created|built|trained) you|who (?:were|are) you (?:made|developed|built|created|trained) by)\b/i,
  /\b(?:what|which) (?:kind of |underlying |language |base |ai |llm |agent )*(?:model|llm|harness|app|runtime|framework|environment|platform) (?:are you|do you|is (?:this|currently|being|in use|active|running|selected)|am i|powers you|are we)\b/i,
  /\b(?:what(?:'s| is| are)|describe|list|tell me about|show me) (?:your|the (?:current|active)) (?:underlying |available |runtime |system |agent |language )?(?:model|name|identity|capabilities|abilities|tools|permissions|harness|environment|framework|context|token budget|input limit|output limit)\b|\b(?:what can you do(?! (?:with|about|for (?!me\b)))|(?:which|what) (?:tools|capabilities|permissions) (?:do you|can you|are available)|where are you running|are you (?:an? )?(?:deepseek|claude|gpt|chatgpt|gemini|qwen)\b)/i,
  /\bhow (?:long|large|big|much|many) (?:is |are |of |a |your |the |current |available |remaining |maximum )*(?:context|tokens?)\b(?! (?:are (?:there )?in|does|did|would|will|in)\b)|\b(?:your|current) (?:context (?:window|length|limit)|token (?:limit|budget))\s*\?/i,
]
export function asksAboutRuntime(question: string) {
  if (question.length > 512) {
    return false
  }
  const text = question
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/([\u4e00-\u9fff]) +(harness)/gi, '$1$2')
  return (
    !/^(?:翻译|改写|润色|总结|translate|rewrite|summarize)/i.test(text) &&
    questions.some((pattern) => pattern.test(text))
  )
}
