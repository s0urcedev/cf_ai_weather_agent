# cf_ai_weather_agent

An AI Agent made to answer question regarding weather built using Cloudflare AI tools

## How to access

Can be accessed and tested by url: https://cf-ai-weather-agent.s0urce.dev

## Tools used

- Back-end (Worker, `/src/index.ts`): TypeScript + Cloudflare **Workers**
- Front-end (UI, `/ui/index.html`): HTML/CSS/JS + Cloudflare **Pages**
- LLM: @cf/meta/llama-3.3-70b-instruct-fp8-fast + Cloudflare **Workers AI**
- Weather tool: OpenWeather API + Cloudflare **ai-utils** (**runWithTools**)
- Memory (chat history): Cloudflare **Durable Objects**