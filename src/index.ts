import { DurableObject } from "cloudflare:workers";
import { runWithTools } from "@cloudflare/ai-utils";
import { env } from "cloudflare:workers";

/**
 * Welcome to Cloudflare Workers! This is your first Durable Objects application.
 *
 * - Run `npm run dev` in your terminal to start a development server
 * - Open a browser tab at http://localhost:8787/ to see your Durable Object in action
 * - Run `npm run deploy` to publish your application
 *
 * Bind resources to your worker in `wrangler.jsonc`. After adding bindings, a type definition for the
 * `Env` object can be regenerated with `npm run cf-typegen`.
 *
 * Learn more at https://developers.cloudflare.com/durable-objects
 */

/** A Durable Object's behavior is defined in an exported Javascript class */
export class ChatSession extends DurableObject<Env> {
    /**
     * The constructor is invoked once upon creation of the Durable Object, i.e. the first call to
     * 	`DurableObjectStub::get` for a given identifier (no-op constructors can be omitted)
     *
     * @param ctx - The interface for interacting with Durable Object state
     * @param env - The interface to reference bindings declared in wrangler.jsonc
     */
    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
    }

    async getHistory(): Promise<Array<{ role: string, content: string }>> {
        return await this.ctx.storage.get('history') ?? [];
    }

    async addMessage(message: { role: string, content: string }): Promise<void> {
        const history = await this.getHistory();
        history.push(message);
        this.ctx.storage.put('history', history);
    }
}

export default {
    /**
     * This is the standard fetch handler for a Cloudflare Worker
     *
     * @param request - The request submitted to the Worker from the client
     * @param env - The interface to reference bindings declared in wrangler.jsonc
     * @param ctx - The execution context of the Worker
     * @returns The response to be sent back to the client
     */
    async fetch(request, env, ctx): Promise<Response> {
        const origin = request.headers.get("Origin") ?? "";
        if (request.method === 'OPTIONS') {
            return new Response(null, { headers: corsHeaders(origin) });
        }

        const url = new URL(request.url);

        if (request.method === 'GET' && url.pathname === '/') {
            return Response.redirect('https://cf-ai-weather-agent.s0urce.dev', 301);
        } else {
            const sessionId = request.headers.get('sessionId');
            if (!sessionId) return new Response('No sessionId', { status: 401, headers: { ...corsHeaders(origin) } });

            const chatSession = env.CHAT_SESSION.getByName(sessionId);

            if (request.method === 'GET' && url.pathname === '/history') {
                return new Response(JSON.stringify(await chatSession.getHistory()), { status: 200, headers: { ...corsHeaders(origin) } });
            } else if (request.method === 'POST' && url.pathname === '/message') {
                const { message } = await request.json() as { message: string };
                await chatSession.addMessage({ role: 'user', content: message});
                const resp = (await runWithTools(
                    env.AI,
                    "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
                    {
                        messages: [
                            {
                                role: 'system',
                                content: "You are an AI agent assitant. You are capable of answering questions regarding current weather in different locations. Answer user's question to the best of your ability using tools provided if needed."
                            },
                            ...(await chatSession.getHistory())
                        ],
                        tools: [
                            {
                                name: "getWeather",
                                description: "Gets the weather for a certain location",
                                parameters: {
                                    type: "object",
                                    properties: {
                                        location: { type: "string", description: "the location" }
                                    },
                                    required: ["location"],
                                },
                                function: getWeather
                            }
                        ]
                    }
                )).response ?? "Unable to generate a response";
                await chatSession.addMessage({ role: 'agent', content: resp});

                return new Response(JSON.stringify({ response: resp }), { status: 200, headers: { ...corsHeaders(origin) } });
            } 
        }

        return new Response('Not Found', { status: 404, headers: { ...corsHeaders(origin) } });
    },
} satisfies ExportedHandler<Env>;

function corsHeaders(origin: string): any {
    const ALLOWED_ORIGINS = [
        "https://cf-ai-weather-agent.s0urce.dev",
        "https://cf-ai-weather-agent-ui.pages.dev"
    ]
    if (ALLOWED_ORIGINS.includes(origin)) {
        return {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type, sessionId",
            "Vary": "Origin"
        };
    }

  return {};
}

async function getWeather(location: string): Promise<any> {
    let resp = await fetch(`http://api.openweathermap.org/geo/1.0/direct?q=${location}&limit=1&appid=${env.OPENWEATHER_API_KEY}`);
    if (!resp.ok) throw new Error("Unable to locate");
    const { lat, lon } = (await resp.json() as [{ lat: number, lon: number }])[0];

    resp = await fetch(`https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&appid=${env.OPENWEATHER_API_KEY}`);
    if (!resp.ok) throw new Error("Unable to get weather");
    return await resp.json();
}