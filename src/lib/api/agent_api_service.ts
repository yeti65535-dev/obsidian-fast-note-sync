import { requestUrl } from "obsidian";

import type FastSync from "../../main";

export interface AgentChatResponse {
  conversationId: string;
  message: string;
  role?: "assistant" | "system" | "error";
  raw?: unknown;
}

interface AgentEnvelope<T> {
  code?: number;
  message?: string;
  data?: T;
}

export class AgentApiService {
  constructor(private plugin: FastSync) { }

  isConfigured(): boolean {
    return !!this.plugin.settings.agentApi || this.canUseFnsRelay();
  }

  async chat(message: string, conversationId: string): Promise<AgentChatResponse> {
    if (!this.plugin.settings.agentApi && this.canUseFnsRelay()) {
      return this.chatViaFnsRelay(message, conversationId);
    }

    const base = this.plugin.settings.agentApi.replace(/\/+$/, "");
    if (!base) {
      throw new Error("Agent service address is not configured and Fast Note Sync relay is unavailable.");
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "x-client": "obsidian-fast-note-sync",
      "x-client-name": encodeURIComponent(this.plugin.getClientName()),
      "x-client-version": (this.plugin.manifest as { version?: string }).version || "",
    };

    if (this.plugin.settings.agentToken) {
      headers.Authorization = `Bearer ${this.plugin.settings.agentToken}`;
    }

    const response = await requestUrl({
      url: `${base}/api/chat`,
      method: "POST",
      headers,
      body: JSON.stringify({
        message,
        conversationId,
        vault: this.plugin.settings.vault,
        fnsApi: this.plugin.settings.api,
        clientName: this.plugin.getClientName(),
      }),
    });

    let json: unknown = response.json;
    if (json === undefined && response.text) {
      try {
        json = JSON.parse(response.text);
      } catch {
        json = { message: response.text };
      }
    }

    if (response.status < 200 || response.status >= 300) {
      const err = json as AgentEnvelope<unknown>;
      throw new Error(err?.message || `Agent request failed with HTTP ${response.status}`);
    }

    const envelope = json as AgentEnvelope<AgentChatResponse>;
    const data = envelope?.data || (json as AgentChatResponse);
    const reply = data?.message || envelope?.message;

    if (!reply) {
      throw new Error("Agent response did not include a message.");
    }

    return {
      conversationId: data?.conversationId || conversationId,
      message: reply,
      role: data?.role || "assistant",
      raw: json,
    };
  }

  private canUseFnsRelay(): boolean {
    return !!(this.plugin.settings.api && this.plugin.settings.apiToken && this.plugin.settings.vault);
  }

  private async chatViaFnsRelay(message: string, conversationId: string): Promise<AgentChatResponse> {
    const requestId = `${conversationId}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
    const inboxPath = `_Agent/inbox/${requestId}.md`;
    const outboxPath = `_Agent/outbox/${requestId}.md`;
    const createdAt = new Date().toISOString();
    const clientName = this.plugin.getClientName();

    const requestNote = [
      "---",
      `id: ${JSON.stringify(requestId)}`,
      `conversationId: ${JSON.stringify(conversationId)}`,
      `status: "new"`,
      `createdAt: ${JSON.stringify(createdAt)}`,
      `clientName: ${JSON.stringify(clientName)}`,
      "---",
      "",
      message,
      "",
    ].join("\n");

    await this.plugin.api.createOrUpdateNote(inboxPath, requestNote);

    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      await new Promise((resolve) => window.setTimeout(resolve, 2500));
      try {
        const note = await this.plugin.api.getNote(outboxPath);
        const reply = this.stripFrontmatter(note.content || "").trim();
        if (reply) {
          return {
            conversationId,
            message: reply,
            role: "assistant",
            raw: note,
          };
        }
      } catch {
        // The sidecar has not written the response note yet.
      }
    }

    throw new Error(`Agent relay timed out waiting for ${outboxPath}`);
  }

  private stripFrontmatter(content: string): string {
    if (!content.startsWith("---")) return content;
    const end = content.indexOf("\n---", 3);
    if (end === -1) return content;
    return content.slice(end + 4).replace(/^\s+/, "");
  }
}
