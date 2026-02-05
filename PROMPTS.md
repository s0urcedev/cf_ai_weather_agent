# Prompts used in development

## Creating the chat page (UI, `/ui/index.htm`)

```text
Create a HTML page with CSS styling on which you can chat with an agent. To load message history call GET /history, to add new message call POST /message. POST /message will also return the response from the agent
```

```text
Add to the JS code a randomly generated sessionId that is an 8 digit hex and pass it with every request in the header sessionId
```

```text
Make sessionId be stored in sessionStorage and make a button to create new chat session (reload the page with new sessionId)
```