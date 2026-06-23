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
    return !!this.plugin.settings.agentApi;
  }

  async chat(message: string, conversationId: string): Promise<AgentChatResponse> {
    const base = this.plugin.settings.agentApi.replace(/\/+$/, "");
    if (!base) {
      throw new Error("Agent service address is not configured.");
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
}

