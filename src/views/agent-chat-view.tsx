import { ItemView, Notice, WorkspaceLeaf, setIcon } from "obsidian";
import { createRoot, Root } from "react-dom/client";
import * as React from "react";

import { AgentApiService } from "../lib/api/agent_api_service";
import { $ } from "../i18n/lang";
import FastSync from "../main";

export const AGENT_CHAT_VIEW_TYPE = "fns-agent-chat-view";

type ChatRole = "user" | "assistant" | "system" | "error";

interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
}

export class AgentChatView extends ItemView {
  root: Root | null = null;
  plugin: FastSync;

  constructor(leaf: WorkspaceLeaf, plugin: FastSync) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return AGENT_CHAT_VIEW_TYPE;
  }

  getDisplayText(): string {
    return $("ui.agent_chat.title");
  }

  getIcon(): string {
    return "bot-message-square";
  }

  async onOpen() {
    this.root = createRoot(this.containerEl.children[1]);
    this.root.render(<AgentChatComponent plugin={this.plugin} />);
  }

  async onClose() {
    if (this.root) {
      this.root.unmount();
    }
  }
}

const ObsidianIcon = ({ icon }: { icon: string }) => {
  const ref = React.useRef<HTMLSpanElement>(null);
  React.useEffect(() => {
    if (ref.current) {
      ref.current.empty();
      setIcon(ref.current, icon);
    }
  }, [icon]);
  return <span ref={ref} className="fns-agent-chat-button-icon" />;
};

const newId = () => `${Date.now()}-${Math.random().toString(16).slice(2)}`;

const AgentChatComponent = ({ plugin }: { plugin: FastSync }) => {
  const service = React.useMemo(() => new AgentApiService(plugin), [plugin]);
  const canUseFnsRelay = !!(plugin.settings.api && plugin.settings.apiToken && plugin.settings.vault);
  const transportLabel = plugin.settings.agentApi || (canUseFnsRelay ? $("ui.agent_chat.fns_relay") : $("ui.agent_chat.not_configured_short"));
  const [conversationId, setConversationId] = React.useState(() => `obsidian-${Date.now()}`);
  const [input, setInput] = React.useState("");
  const [isSending, setIsSending] = React.useState(false);
  const [messages, setMessages] = React.useState<ChatMessage[]>([
    {
      id: newId(),
      role: "system",
      content: service.isConfigured() ? $("ui.agent_chat.ready") : $("ui.agent_chat.not_configured"),
    },
  ]);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages, isSending]);

  const appendMessage = React.useCallback((message: ChatMessage) => {
    setMessages((prev) => [...prev, message]);
  }, []);

  const send = React.useCallback(async () => {
    const content = input.trim();
    if (!content || isSending) return;

    if (!service.isConfigured()) {
      new Notice($("ui.agent_chat.not_configured"));
      return;
    }

    setInput("");
    appendMessage({ id: newId(), role: "user", content });
    setIsSending(true);

    try {
      const response = await service.chat(content, conversationId);
      setConversationId(response.conversationId);
      appendMessage({
        id: newId(),
        role: response.role === "error" ? "error" : "assistant",
        content: response.message,
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      appendMessage({ id: newId(), role: "error", content: message });
      new Notice(message);
    } finally {
      setIsSending(false);
    }
  }, [appendMessage, conversationId, input, isSending, service]);

  const reset = React.useCallback(() => {
    setConversationId(`obsidian-${Date.now()}`);
    setMessages([
      {
        id: newId(),
        role: "system",
        content: service.isConfigured() ? $("ui.agent_chat.ready") : $("ui.agent_chat.not_configured"),
      },
    ]);
  }, [service]);

  return (
    <div className="fns-agent-chat">
      <div className="fns-agent-chat-header">
        <div>
          <div className="fns-agent-chat-title">{$("ui.agent_chat.title")}</div>
          <div className="fns-agent-chat-subtitle">{transportLabel}</div>
        </div>
        <button
          className="clickable-icon fns-agent-chat-icon-button"
          aria-label={$("ui.agent_chat.clear")}
          title={$("ui.agent_chat.clear")}
          onClick={reset}
        >
          <ObsidianIcon icon="refresh-cw" />
        </button>
      </div>

      <div className="fns-agent-chat-messages" ref={scrollRef}>
        {messages.map((message) => (
          <div key={message.id} className={`fns-agent-chat-message is-${message.role}`}>
            <div className="fns-agent-chat-role">
              {message.role === "user" ? $("ui.agent_chat.you") : message.role === "assistant" ? $("ui.agent_chat.agent") : message.role}
            </div>
            <div className="fns-agent-chat-content">{message.content}</div>
          </div>
        ))}
        {isSending && (
          <div className="fns-agent-chat-message is-system">
            <div className="fns-agent-chat-role">{$("ui.agent_chat.agent")}</div>
            <div className="fns-agent-chat-content">{$("ui.agent_chat.thinking")}</div>
          </div>
        )}
      </div>

      <div className="fns-agent-chat-input">
        <textarea
          value={input}
          placeholder={$("ui.agent_chat.placeholder")}
          disabled={isSending}
          onChange={(e) => setInput(e.currentTarget.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              void send();
            }
          }}
        />
        <button
          className="mod-cta fns-agent-chat-send"
          disabled={isSending || !input.trim()}
          onClick={() => void send()}
        >
          <ObsidianIcon icon="send" />
          <span>{$("ui.agent_chat.send")}</span>
        </button>
      </div>
    </div>
  );
};
