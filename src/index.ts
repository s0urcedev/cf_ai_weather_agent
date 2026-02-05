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
        const url = new URL(request.url);

        if (request.method === 'GET' && url.pathname === '/') {
            return new Response(indexHTML(), {
                status: 200,
                headers: { 'Content-Type': 'text/html' },
            });
        } else {
            const sessionId = request.headers.get('sessionId');
            if (!sessionId) return new Response('No sessionId', { status: 401 });

            const chatSession = env.CHAT_SESSION.getByName(sessionId);

            if (request.method === 'GET' && url.pathname === '/history') {
                return new Response(JSON.stringify(await chatSession.getHistory()), { status: 200 });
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

                return new Response(JSON.stringify({ response: resp }), { status: 200 });
            } 
        }

        return new Response('Not Found', { status: 404 });
    },
} satisfies ExportedHandler<Env>;

async function getWeather(location: string): Promise<any> {
    let resp = await fetch(`http://api.openweathermap.org/geo/1.0/direct?q=${location}&limit=1&appid=${env.OPENWEATHER_API_KEY}`);
    if (!resp.ok) throw new Error("Unable to locate");
    const { lat, lon } = (await resp.json() as [{ lat: number, lon: number }])[0];

    resp = await fetch(`https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&appid=${env.OPENWEATHER_API_KEY}`);
    if (!resp.ok) throw new Error("Unable to get weather");
    return await resp.json();
}

function indexHTML(): string {
    return `
        <!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Weather Agent Chat</title>
            <style>
            * {
                margin: 0;
                padding: 0;
                box-sizing: border-box;
            }

            body {
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
                background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                height: 100vh;
                display: flex;
                justify-content: center;
                align-items: center;
            }

            .chat-container {
                width: 90%;
                max-width: 600px;
                height: 90vh;
                background: white;
                border-radius: 12px;
                box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
                display: flex;
                flex-direction: column;
            }

            .chat-header {
                padding: 20px;
                background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                color: white;
                border-radius: 12px 12px 0 0;
                font-size: 18px;
                font-weight: bold;
                display: flex;
                justify-content: space-between;
                align-items: center;
            }

            .chat-header button {
                padding: 8px 16px;
                background: rgba(255, 255, 255, 0.2);
                color: white;
                border: 1px solid white;
                border-radius: 6px;
                cursor: pointer;
                font-weight: bold;
                transition: background 0.3s;
            }

            .chat-header button:hover {
                background: rgba(255, 255, 255, 0.3);
            }

            .chat-messages {
                flex: 1;
                overflow-y: auto;
                padding: 20px;
                display: flex;
                flex-direction: column;
                gap: 12px;
            }

            .message {
                padding: 12px 16px;
                border-radius: 8px;
                max-width: 80%;
                word-wrap: break-word;
                animation: slideIn 0.3s ease-in-out;
            }

            @keyframes slideIn {
                from {
                opacity: 0;
                transform: translateY(10px);
                }
                to {
                opacity: 1;
                transform: translateY(0);
                }
            }

            .message.user {
                align-self: flex-end;
                background: #667eea;
                color: white;
            }

            .message.agent {
                align-self: flex-start;
                background: #f0f0f0;
                color: #333;
            }

            .message.loading {
                font-style: italic;
                color: #999;
            }

            .chat-input-area {
                padding: 20px;
                border-top: 1px solid #e0e0e0;
                display: flex;
                gap: 10px;
            }

            .chat-input-area input {
                flex: 1;
                padding: 12px;
                border: 1px solid #ddd;
                border-radius: 8px;
                font-size: 16px;
                font-family: inherit;
                outline: none;
                transition: border-color 0.3s;
            }

            .chat-input-area input:focus {
                border-color: #667eea;
            }

            .chat-input-area button {
                padding: 12px 24px;
                background: #667eea;
                color: white;
                border: none;
                border-radius: 8px;
                cursor: pointer;
                font-weight: bold;
                transition: background 0.3s;
            }

            .chat-input-area button:hover {
                background: #764ba2;
            }

            .chat-input-area button:disabled {
                background: #ccc;
                cursor: not-allowed;
            }
            </style>
        </head>
        <body>
            <div class="chat-container">
            <div class="chat-header">
                <span>Weather Agent</span>
                <button id="newChatButton">New Chat</button>
            </div>
            <div class="chat-messages" id="messagesContainer"></div>
            <div class="chat-input-area">
                <input 
                type="text" 
                id="messageInput" 
                placeholder="Ask about the weather..."
                autocomplete="off"
                >
                <button id="sendButton">Send</button>
            </div>
            </div>

            <script>
            const messagesContainer = document.getElementById('messagesContainer');
            const messageInput = document.getElementById('messageInput');
            const sendButton = document.getElementById('sendButton');
            const newChatButton = document.getElementById('newChatButton');

            function getOrCreateSessionId() {
                let sessionId = sessionStorage.getItem('sessionId');
                if (!sessionId) {
                sessionId = Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0');
                sessionStorage.setItem('sessionId', sessionId);
                }
                return sessionId;
            }

            const sessionId = getOrCreateSessionId();

            async function loadHistory() {
                try {
                const response = await fetch('/history', {
                    headers: { 'sessionId': sessionId }
                });
                const messages = await response.json();
                messagesContainer.innerHTML = '';
                messages.forEach(msg => addMessageToUI(msg.content, msg.role));
                } catch (error) {
                console.error('Failed to load history:', error);
                }
            }

            function addMessageToUI(content, role) {
                const messageEl = document.createElement('div');
                messageEl.className = 'message ' + role;
                messageEl.textContent = content;
                messagesContainer.appendChild(messageEl);
                messagesContainer.scrollTop = messagesContainer.scrollHeight;
            }

            async function sendMessage() {
                const content = messageInput.value.trim();
                if (!content) return;

                addMessageToUI(content, 'user');
                messageInput.value = '';
                sendButton.disabled = true;

                try {
                const response = await fetch('/message', {
                    method: 'POST',
                    headers: { 
                    'Content-Type': 'application/json',
                    'sessionId': sessionId
                    },
                    body: JSON.stringify({ message: content })
                });

                const data = await response.json();
                addMessageToUI(data.response || data, 'agent');
                } catch (error) {
                addMessageToUI('Error: Failed to get response from agent', 'agent');
                console.error('Failed to send message:', error);
                } finally {
                sendButton.disabled = false;
                messageInput.focus();
                }
            }

            function startNewChat() {
                sessionStorage.removeItem('sessionId');
                location.reload();
            }

            sendButton.addEventListener('click', sendMessage);
            messageInput.addEventListener('keypress', (e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
                }
            });
            newChatButton.addEventListener('click', startNewChat);

            loadHistory();
            messageInput.focus();
            </script>
        </body>
        </html>`;
}