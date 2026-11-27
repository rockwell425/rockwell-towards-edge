(() => {
  "use strict";
  function createScrollTools(deps) {
    const { getMessageElements, sleep } = deps;
    function getScrollableAncestors(element) {
      const result=[]; let current=element?.parentElement;
      while(current && current!==document.body){ const style=getComputedStyle(current); if(/(auto|scroll|overlay)/.test(style.overflowY)&&current.scrollHeight>current.clientHeight+120) result.push(current); current=current.parentElement; }
      return result;
    }
    function scoreScrollable(element, platform, extractionMode){ if(!element) return -1; const messageCount=getMessageElements(element,platform,{mode:extractionMode}).length; const area=Math.max(1,element.clientHeight*element.clientWidth); return messageCount*1e6+area; }
    function findBestScrollable(platform, extractionMode){
      const messages=getMessageElements(document,platform,{mode:extractionMode}); const anchor=messages.at(-1)||document.querySelector("main")||document.body; const ancestors=getScrollableAncestors(anchor);
      if(ancestors.length) return ancestors.sort((a,b)=>scoreScrollable(b,platform,extractionMode)-scoreScrollable(a,platform,extractionMode))[0];
      const candidates=Array.from(document.querySelectorAll("main, section, div")).filter((element)=>{ const style=getComputedStyle(element); return /(auto|scroll|overlay)/.test(style.overflowY)&&element.scrollHeight>element.clientHeight+120; });
      candidates.sort((a,b)=>scoreScrollable(b,platform,extractionMode)-scoreScrollable(a,platform,extractionMode)); return candidates[0]||null;
    }
    function createScrollAdapter(platform, extractionMode){
      const element=findBestScrollable(platform,extractionMode);
      if(element) return {kind:"element",element,get top(){return element.scrollTop},get max(){return Math.max(0,element.scrollHeight-element.clientHeight)},get viewport(){return element.clientHeight||window.innerHeight},setTop(value){element.scrollTop=Math.max(0,Math.min(value,this.max))},signature(){return `${Math.round(element.scrollTop)}:${element.scrollHeight}:${element.clientHeight}`}};
      const scrollingElement=document.scrollingElement||document.documentElement;
      return {kind:"document",element:scrollingElement,get top(){return window.scrollY||scrollingElement.scrollTop||0},get max(){return Math.max(0,scrollingElement.scrollHeight-window.innerHeight)},get viewport(){return window.innerHeight},setTop(value){window.scrollTo({top:Math.max(0,Math.min(value,this.max)),behavior:"auto"})},signature(){return `${Math.round(this.top)}:${scrollingElement.scrollHeight}:${window.innerHeight}`}};
    }
    function stopReason(session){ if(session.cancelled) return "cancelled"; if(Date.now()-session.startedAt>=session.maxDurationMs) return "timeout"; return ""; }
    async function waitForPageSettle(session,delay=420){ const speedFactor=session.speedMode==="fast"?.42:session.speedMode==="balanced"?.7:1; const adjustedDelay=Math.max(80,Math.round(delay*speedFactor)); const end=Date.now()+adjustedDelay; while(Date.now()<end){ if(stopReason(session)) return; await sleep(Math.min(70,end-Date.now())); } if(!stopReason(session)&&!document.hidden) await new Promise((resolve)=>requestAnimationFrame(()=>requestAnimationFrame(resolve))); }
    return {createScrollAdapter,stopReason,waitForPageSettle};
  }
  function createMessageCollector(deps){
    const { fnv1a,normalizeText,mergeCapturedMessage,blocksEquivalent,messageRichness,extractVisibleMessages,snapshotMessage,setHint,inferRoleFromElement,safeQueryAll }=deps;
    return class MessageCollector {
      constructor(platform,extractionMode,captureOptions={}){this.platform=platform;this.extractionMode=extractionMode;this.captureOptions=captureOptions;this.map=new Map();this.orderIndex=new Map();this.fingerprintIndex=new Map();this.sequence=0;this.duplicates=0;this.updates=0;this.userCount=0;this.assistantCount=0;}
      fingerprint(message){return `${message.role}:${fnv1a(normalizeText(message.plainText||""))}`}
      indexMessage(message){if(Number.isFinite(message.order))this.orderIndex.set(`${message.role}:${message.order}`,message.id);const fingerprint=this.fingerprint(message),ids=this.fingerprintIndex.get(fingerprint)||[];if(!ids.includes(message.id))ids.push(message.id);this.fingerprintIndex.set(fingerprint,ids)}
      resolveExistingId(message){if(this.map.has(message.id))return message.id;if(Number.isFinite(message.order)){const byOrder=this.orderIndex.get(`${message.role}:${message.order}`);if(byOrder&&this.map.has(byOrder))return byOrder}const ids=this.fingerprintIndex.get(this.fingerprint(message))||[];return ids.length===1&&this.map.has(ids[0])?ids[0]:""}
      addMessage(message){if(!message?.plainText)return false;const existingId=this.resolveExistingId(message);if(!existingId){const record={...message,sequence:this.sequence++};this.map.set(record.id,record);this.indexMessage(record);if(record.role==="user")this.userCount++;else if(record.role==="assistant")this.assistantCount++;return true}this.duplicates++;const existing=this.map.get(existingId),merged=mergeCapturedMessage(existing,{...message,id:existingId});if(messageRichness(merged)>messageRichness(existing)||!blocksEquivalent(merged.blocks,existing.blocks)){this.map.set(existingId,merged);this.updates++;}return false}
      addMessages(messages=[]){let added=0;for(const message of messages)if(this.addMessage(message))added++;return added}
      addVisible(){return this.addMessages(extractVisibleMessages(document,this.platform,{...this.captureOptions,mode:this.extractionMode}).map((message)=>({...message,captureSource:"dom"})))}
      addNode(node){let element=node?.nodeType===1?node:node?.parentElement;if(!element?.querySelectorAll)return 0;const candidates=[],seen=new Set(),addCandidate=(candidate,role="")=>{if(!candidate||seen.has(candidate))return;seen.add(candidate);if(role)setHint(candidate,role);candidates.push(candidate)};for(const entry of this.platform.messageSelectors||[]){try{if(element.matches?.(entry.selector))addCandidate(element,entry.role||inferRoleFromElement(element,this.platform))}catch{}safeQueryAll(element,entry.selector).forEach((candidate)=>addCandidate(candidate,entry.role||inferRoleFromElement(candidate,this.platform)))}const generic='[data-message-author-role], [data-role="user"], [data-role="assistant"], [data-author="user"], [data-author="assistant"], user-query, model-response';try{if(element.matches?.(generic))addCandidate(element,inferRoleFromElement(element,this.platform))}catch{}safeQueryAll(element,generic).forEach((candidate)=>addCandidate(candidate,inferRoleFromElement(candidate,this.platform)));if(!candidates.length){for(const selector of [...(this.platform.messageSelectors||[]).map((entry)=>entry.selector),generic]){try{const closest=element.closest?.(selector);if(closest){addCandidate(closest,inferRoleFromElement(closest,this.platform));break}}catch{}}}if(this.platform.id==="chatgpt"&&!candidates.length){const turn=element.closest?.('[data-testid^="conversation-turn-"]');if(turn)addCandidate(turn,inferRoleFromElement(turn,this.platform))}const messages=candidates.map((candidate)=>snapshotMessage(candidate,this.platform,{...this.captureOptions,mode:this.extractionMode})).filter((message)=>message?.plainText).map((message)=>({...message,captureSource:"dom-mutation"}));return this.addMessages(messages)}
      addMutationNodes(nodes=[]){const list=Array.from(nodes).filter(Boolean);if(list.length>180)return this.addVisible();let added=0;for(const node of list)added+=this.addNode(node);return added}
      values(){return Array.from(this.map.values()).sort((a,b)=>Number.isFinite(a.order)&&Number.isFinite(b.order)&&a.order!==b.order?a.order-b.order:a.sequence-b.sequence).map(({sequence,...message})=>message)}
      stats(){return{total:this.map.size,user:this.userCount,assistant:this.assistantCount,duplicates:this.duplicates,updates:this.updates}}
    };
  }
  globalThis.RockwellCaptureCore={version:"0.8.0",createScrollTools,createMessageCollector};
})();
