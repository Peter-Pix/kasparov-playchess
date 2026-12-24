import test from 'node:test';
import assert from 'node:assert/strict';
import { completeChat, llmModelName } from '../src/lib/llm/ollama.ts';
test('retired env model aliases are migrated for both direct and local hosts', async () => {
  const priorModel=process.env.OLLAMA_MODEL, priorUrl=process.env.OLLAMA_BASE_URL, originalFetch=globalThis.fetch;
  try {
    for (const [url, expected] of [['https://ollama.com','deepseek-v4.1-flash:1214'],['http://127.0.0.1:11434','deepseek-v4.1-flash:1214-cloud']]) {
      process.env.OLLAMA_BASE_URL=url;
      for (const old of ['kimi-k2.7-code','kimi-k2.7-code:cloud','deepseek-v4-pro','deepseek-v4-pro:0813','deepseek-v4-pro:0813-cloud']) {
        process.env.OLLAMA_MODEL=old;
        assert.equal(llmModelName(),expected);
        globalThis.fetch=async (target,options)=> {
          assert.equal(target,url+'/api/chat');
          const body=JSON.parse(options.body);
          assert.equal(body.model,expected);
          assert.equal(body.think,false);
          return Response.json({message:{content:'ok'}});
        };
        assert.equal(await completeChat({messages:[{role:'user',content:'test'}]}),'ok');
      }
    }
    process.env.OLLAMA_MODEL='gemma4:31b';
    assert.equal(llmModelName(),'gemma4:31b');
  } finally {
    priorModel===undefined?delete process.env.OLLAMA_MODEL:process.env.OLLAMA_MODEL=priorModel;
    priorUrl===undefined?delete process.env.OLLAMA_BASE_URL:process.env.OLLAMA_BASE_URL=priorUrl;
    globalThis.fetch=originalFetch;
  }
});