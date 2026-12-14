import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { formatMinutes } from '../lib/format';
import type { ChatMessage, ConvRef } from '../types';
import { Collapse } from './ui/Collapse';

const WOOTDESK_CONVERSATION_URL = 'https://app.wootdesk.com.br/app/accounts/3/conversations/';

type Load = { state: 'idle' } | { state: 'loading' } | { state: 'error' } | { state: 'ok'; messages: ChatMessage[] };

const hhmm = (ts: number): string => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export function ConversationRow({ conv }: { conv: ConvRef }) {
  const [open, setOpen] = useState(false);
  const [load, setLoad] = useState<Load>({ state: 'idle' });

  async function toggle(): Promise<void> {
    const next = !open;
    setOpen(next);
    if (!next) return;
    setLoad({ state: 'loading' });
    try {
      const res = await fetch(`/api/conversations/${conv.id}/messages`);
      if (!res.ok) throw new Error(String(res.status));
      setLoad({ state: 'ok', messages: (await res.json()) as ChatMessage[] });
    } catch {
      setLoad({ state: 'error' });
    }
  }

  return (
    <div className="conv">
      <button type="button" className="conv__head" aria-expanded={open} onClick={() => void toggle()}>
        <span>
          {conv.contact ?? `conversa ${conv.id}`}
          {conv.assignee ? <small> · {conv.assignee}</small> : <small> · sem atendente</small>}
        </span>
        <b>{formatMinutes(conv.waitingMin)}</b>
      </button>
      <Collapse open={open}>
        <div className="conv__body">
          {load.state === 'loading' && <p className="muted" aria-busy="true">carregando mensagens…</p>}
          {load.state === 'error' && <p className="muted">Não foi possível carregar as mensagens.</p>}
          {load.state === 'ok' &&
            load.messages.map((m, i) => (
              <p key={i} className={`msg${m.out ? ' msg--out' : ''}`}>
                <small>
                  {m.who} · {hhmm(m.ts)}
                </small>
                {m.text}
              </p>
            ))}
          <a href={`${WOOTDESK_CONVERSATION_URL}${conv.id}`} target="_blank" rel="noopener noreferrer">
            Abrir no WootDesk <ExternalLink size={13} aria-hidden="true" />
          </a>
        </div>
      </Collapse>
    </div>
  );
}
