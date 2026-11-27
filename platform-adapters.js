(() => {
  "use strict";
  const definitions = [
    { id:"chatgpt", platform:"ChatGPT", assistantLabel:"ChatGPT", hosts:["chatgpt.com","chat.openai.com"], titleSuffix:/\s*[|\-–—]\s*ChatGPT\s*$/i,
      messageSelectors:[{selector:'[data-message-author-role="user"]',role:"user"},{selector:'[data-message-author-role="assistant"]',role:"assistant"}],
      titleSelectors:["main h1","main h2"],
      modelSelectors:['[data-testid="model-switcher-dropdown-button"]','[data-testid*="model-switcher" i]','[data-testid*="model" i]','[class*="model-switcher" i]',"[data-model]","[data-model-slug]","[data-message-model-slug]",'[aria-label*="model" i]','[aria-label*="GPT" i]','[aria-label*="ChatGPT" i]','header button[aria-haspopup="menu"]',"header button",'header [role="button"]',"nav button",'main button[aria-haspopup="menu"]'] },
    { id:"claude", platform:"Claude", assistantLabel:"Claude", hosts:["claude.ai"], titleSuffix:/\s*[|\-–—]\s*Claude\s*$/i,
      messageSelectors:[{selector:'[data-testid="user-message"]',role:"user"},{selector:'[data-testid="assistant-message"]',role:"assistant"},{selector:'[class~="font-user-message"], [class*="!font-user-message"]',role:"user"},{selector:'[class~="font-claude-response"]',role:"assistant"},{selector:'[class~="font-claude-response-body"]',role:"assistant"},{selector:'[data-is-streaming="true"]',role:"assistant"}],
      titleSelectors:['[data-testid="conversation-title"]','[aria-current="page"]',"main h1"],
      modelSelectors:['[data-testid*="model" i]',"[data-model]",'[aria-label*="model" i]','header button[aria-haspopup="menu"]',"header button"] },
    { id:"gemini", platform:"Gemini", assistantLabel:"Gemini", hosts:["gemini.google.com"], titleSuffix:/\s*[|\-–—]\s*Gemini\s*$/i,
      messageSelectors:[{selector:"user-query",role:"user"},{selector:"model-response",role:"assistant"},{selector:'[data-test-id="user-query"], [data-testid="user-query"]',role:"user"},{selector:'[data-test-id="model-response"], [data-testid="model-response"]',role:"assistant"},{selector:'[class~="user-query-container"]',role:"user"},{selector:'[class~="model-response"]',role:"assistant"}],
      titleSelectors:['[data-test-id="conversation-title"]','[data-testid="conversation-title"]',"main h1"],
      modelSelectors:['[data-test-id*="model" i]','[data-testid*="model" i]',"[data-model]",'[aria-label*="model" i]','header button[aria-haspopup="menu"]',"header button"] },
    { id:"deepseek", platform:"DeepSeek", assistantLabel:"DeepSeek", hosts:["chat.deepseek.com","deepseek.com","www.deepseek.com"], titleSuffix:/\s*[|\-–—]\s*DeepSeek\s*$/i,
      messageSelectors:[{selector:'[data-message-author-role="user"], [data-role="user"]',role:"user"},{selector:'[data-message-author-role="assistant"], [data-role="assistant"]',role:"assistant"},{selector:"._9663006 .fbb737a4",role:"user"},{selector:".ds-message",role:null},{selector:'[class*="_43c05b5"]',role:"assistant"},{selector:"div.ds-markdown",role:"assistant"}],
      titleSelectors:[".afa34042.e37a04e4.e0a1edb7",'[aria-current="page"]',"main h1"],
      modelSelectors:['[data-testid*="model" i]',"[data-model]",'[aria-label*="model" i]','header button[aria-haspopup="menu"]','main button[aria-pressed="true"]',"main button"] },
    { id:"glm", platform:"智谱清言", assistantLabel:"智谱清言", hosts:["chatglm.cn","www.chatglm.cn"], titleSuffix:/\s*[|\-–—]\s*(智谱清言|ChatGLM)\s*$/i,
      messageSelectors:[{selector:'[data-message-author-role="user"], [data-role="user"], [data-author="user"]',role:"user"},{selector:'[data-message-author-role="assistant"], [data-role="assistant"], [data-author="assistant"]',role:"assistant"},{selector:'[data-testid*="user-message" i], [data-test-id*="user-message" i]',role:"user"},{selector:'[data-testid*="assistant-message" i], [data-test-id*="assistant-message" i]',role:"assistant"},{selector:'[class*="user-message" i], [class*="question" i]',role:"user"},{selector:'[class*="assistant-message" i], [class*="answer" i], [class*="markdown" i]',role:"assistant"}],
      titleSelectors:['[data-testid="conversation-title"]','[aria-current="page"]',"main h1","main h2"],
      modelSelectors:['[data-testid*="model" i]','[data-test-id*="model" i]',"[data-model]",'[aria-label*="model" i]','[aria-label*="GLM" i]','header button[aria-haspopup="menu"]',"header button",'main button[aria-pressed="true"]'] }
  ];
  const byId = Object.fromEntries(definitions.map((d) => [d.id, d]));
  const hostnameFrom = (doc) => { try { return (doc?.location?.hostname || globalThis.location?.hostname || "").toLowerCase(); } catch { return ""; } };
  function detect(doc = globalThis.document) {
    const hostname = hostnameFrom(doc);
    const exact = definitions.find((d) => d.hosts.includes(hostname));
    if (exact) return exact;
    if (doc?.querySelector?.("user-query, model-response")) return byId.gemini;
    if (doc?.querySelector?.('[data-testid="user-message"], .font-claude-response, .font-user-message')) return byId.claude;
    if (doc?.querySelector?.(".ds-message, .ds-markdown, .fbb737a4")) return byId.deepseek;
    if (doc?.querySelector?.("[data-message-author-role], [data-role]") && /智谱清言|ChatGLM|GLM-/i.test(`${doc.title || ""} ${doc.body?.innerText || ""}`)) return byId.glm;
    return byId.chatgpt;
  }
  function supportedHost(hostname="") { const h=String(hostname).toLowerCase(); return definitions.some((d)=>d.hosts.includes(h)); }
  globalThis.RockwellPlatformAdapters = {
    version: "0.8.0",
    definitions,
    byId,
    detect,
    supportedHost,
    titleSelectors(id) { return byId[id]?.titleSelectors || ["main h1"]; },
    modelSelectors(id) { return byId[id]?.modelSelectors || []; }
  };
})();
