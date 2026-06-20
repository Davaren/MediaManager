import { useCallback, useRef, useState } from 'react';
import { api } from '../api';
import { createMicCapture, createPcmPlayback } from '../lib/xaiRealtimeAudio';
import type { AssistantChatResponse, AssistantScreenContext, AssistantSessionState } from '../shared/types';
import { voiceToolOutputFromResponse } from '../shared/voiceToolOutput';

export type VoiceSessionStatus = 'idle' | 'connecting' | 'connected' | 'error';
export type VoicePhase =
  | 'idle'
  | 'listening'
  | 'hearing'
  | 'speaking'
  | 'thinking'
  | 'toolRunning';

function readInputTranscript(msg: Record<string, unknown>): string | undefined {
  const direct = msg.transcript;
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  const item = msg.item as Record<string, unknown> | undefined;
  const nested = item?.input_audio_transcription as Record<string, unknown> | undefined;
  const nestedText = nested?.transcript;
  if (typeof nestedText === 'string' && nestedText.trim()) return nestedText.trim();
  return undefined;
}

export interface VoiceStartOptions {
  context?: AssistantScreenContext;
  sessionState?: AssistantSessionState;
  scopeLocationIds?: string[];
  onToolResult?: (response: AssistantChatResponse) => void;
  onSessionState?: (state: AssistantSessionState) => void;
  onUserTranscript?: (text: string) => void;
  onAssistantTranscript?: (text: string) => void;
}

interface PendingFunctionCall {
  call_id: string;
  name: string;
  arguments: string;
}

export function useXaiVoiceSession() {
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState<VoiceSessionStatus>('idle');
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [liveUserTranscript, setLiveUserTranscript] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const micRef = useRef<Awaited<ReturnType<typeof createMicCapture>> | null>(null);
  const playbackRef = useRef<ReturnType<typeof createPcmPlayback> | null>(null);
  const optionsRef = useRef<VoiceStartOptions>({});
  const sessionStateRef = useRef<AssistantSessionState | undefined>();
  const lastUserTranscriptRef = useRef('');
  const assistantTranscriptRef = useRef('');
  const pendingCallsRef = useRef<PendingFunctionCall[]>([]);
  const responseDoneRef = useRef(false);
  const processingBatchRef = useRef(false);
  const stoppedRef = useRef(false);

  const cleanup = useCallback(() => {
    stoppedRef.current = true;
    wsRef.current?.close();
    wsRef.current = null;
    micRef.current?.stop();
    micRef.current = null;
    playbackRef.current?.stop();
    playbackRef.current = null;
    pendingCallsRef.current = [];
    responseDoneRef.current = false;
    processingBatchRef.current = false;
    setActive(false);
    setStatus('idle');
    setPhase('idle');
    setMicLevel(0);
    setLiveUserTranscript('');
  }, []);

  const stop = useCallback(() => {
    cleanup();
  }, [cleanup]);

  const sendWs = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const processFunctionCallBatch = useCallback(async () => {
    if (processingBatchRef.current || !responseDoneRef.current) return;
    const batch = pendingCallsRef.current;
    if (batch.length === 0) return;

    processingBatchRef.current = true;
    pendingCallsRef.current = [];
    responseDoneRef.current = false;
    setPhase('toolRunning');

    try {
      if (typeof api.runAssistantVoiceTool !== 'function') return;

      for (const call of batch) {
        if (stoppedRef.current) break;
        let args: Record<string, unknown> = {};
        try {
          args = call.arguments ? JSON.parse(call.arguments) : {};
        } catch {
          args = {};
        }

        let result: AssistantChatResponse;
        try {
          result = await api.runAssistantVoiceTool({
            tool: call.name,
            args,
            userMessage: lastUserTranscriptRef.current,
            context: optionsRef.current.context,
            sessionState: sessionStateRef.current,
            scopeLocationIds: optionsRef.current.scopeLocationIds,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          result = { reply: message, toolUsed: call.name };
        }

        if (result.sessionState) {
          sessionStateRef.current = result.sessionState;
          optionsRef.current.onSessionState?.(result.sessionState);
        }
        optionsRef.current.onToolResult?.(result);

        sendWs({
          type: 'conversation.item.create',
          item: {
            type: 'function_call_output',
            call_id: call.call_id,
            output: JSON.stringify(voiceToolOutputFromResponse(result)),
          },
        });
      }

      setPhase('thinking');
      await playbackRef.current?.waitForPlaybackComplete();
      if (!stoppedRef.current) {
        sendWs({ type: 'response.create' });
        setPhase('listening');
      }
    } finally {
      processingBatchRef.current = false;
      if (pendingCallsRef.current.length > 0 && responseDoneRef.current) {
        void processFunctionCallBatch();
      }
    }
  }, [sendWs]);

  const handleServerEvent = useCallback(
    (msg: Record<string, unknown>) => {
      const type = msg.type as string | undefined;
      if (!type) return;

      if (type === 'response.output_audio.delta') {
        const delta = msg.delta as string | undefined;
        if (delta) {
          setPhase('speaking');
          playbackRef.current?.enqueueBase64Pcm(delta);
        }
        return;
      }

      if (type === 'response.audio_transcript.delta') {
        const delta = msg.delta as string | undefined;
        if (delta) assistantTranscriptRef.current += delta;
        return;
      }

      if (type === 'response.audio_transcript.done') {
        const transcript = (msg.transcript as string | undefined) ?? assistantTranscriptRef.current;
        if (transcript.trim()) {
          optionsRef.current.onAssistantTranscript?.(transcript);
        }
        assistantTranscriptRef.current = '';
        return;
      }

      if (type === 'conversation.item.input_audio_transcription.updated') {
        const transcript = readInputTranscript(msg);
        if (transcript) {
          lastUserTranscriptRef.current = transcript;
          setLiveUserTranscript(transcript);
          setPhase('hearing');
        }
        return;
      }

      if (type === 'conversation.item.input_audio_transcription.completed') {
        const transcript = readInputTranscript(msg) ?? lastUserTranscriptRef.current;
        if (transcript.trim()) {
          lastUserTranscriptRef.current = transcript;
          optionsRef.current.onUserTranscript?.(transcript);
        }
        setLiveUserTranscript('');
        setPhase('thinking');
        return;
      }

      if (type === 'input_audio_buffer.speech_started') {
        setPhase('hearing');
        assistantTranscriptRef.current = '';
        return;
      }

      if (type === 'input_audio_buffer.speech_stopped') {
        setPhase('thinking');
        return;
      }

      if (type === 'response.function_call_arguments.done') {
        const name = msg.name as string | undefined;
        const callId = msg.call_id as string | undefined;
        if (name && callId) {
          pendingCallsRef.current.push({
            call_id: callId,
            name,
            arguments: (msg.arguments as string | undefined) ?? '{}',
          });
        }
        return;
      }

      if (type === 'response.done') {
        responseDoneRef.current = true;
        if (pendingCallsRef.current.length > 0) {
          void processFunctionCallBatch();
        } else {
          setPhase('listening');
        }
        return;
      }
    },
    [processFunctionCallBatch],
  );

  const start = useCallback(
    async (options: VoiceStartOptions = {}) => {
      if (typeof api.createAssistantVoiceSession !== 'function') {
        setError('Voice session API unavailable — restart the app after updating.');
        setStatus('error');
        return;
      }

      stoppedRef.current = false;
      optionsRef.current = options;
      sessionStateRef.current = options.sessionState;
      lastUserTranscriptRef.current = '';
      assistantTranscriptRef.current = '';
      pendingCallsRef.current = [];
      responseDoneRef.current = false;
      processingBatchRef.current = false;
      setError(null);
      setStatus('connecting');
      setPhase('listening');
      setMicLevel(0);
      setLiveUserTranscript('');

      let mic: Awaited<ReturnType<typeof createMicCapture>> | null = null;
      try {
        mic = await createMicCapture(
          (base64) => {
            sendWs({
              type: 'input_audio_buffer.append',
              audio: base64,
            });
          },
          { onLevel: setMicLevel },
        );
        micRef.current = mic;
      } catch (err) {
        setStatus('error');
        setError(
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Microphone permission denied'
            : err instanceof Error
              ? err.message
              : String(err),
        );
        setPhase('idle');
        return;
      }

      playbackRef.current = createPcmPlayback();

      try {
        const session = await api.createAssistantVoiceSession({
          context: options.context,
          sessionState: options.sessionState,
          scopeLocationIds: options.scopeLocationIds,
        });

        const ws = new WebSocket(`wss://api.x.ai/v1/realtime?model=${encodeURIComponent(session.model)}`, [
          `xai-client-secret.${session.clientSecret}`,
        ]);
        wsRef.current = ws;

        ws.onopen = () => {
          if (stoppedRef.current) {
            ws.close();
            return;
          }
          setStatus('connected');
          setActive(true);
          setPhase('listening');

          sendWs({
            type: 'session.update',
            session: session.session,
          });

          mic?.drainEarlyBuffer();
        };

        ws.onerror = () => {
          if (!stoppedRef.current) {
            setStatus('error');
            setError('Voice connection failed');
            cleanup();
          }
        };

        ws.onclose = () => {
          if (!stoppedRef.current) {
            cleanup();
          }
        };

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
            handleServerEvent(msg);
          } catch {
            // ignore malformed realtime events
          }
        };
      } catch (err) {
        micRef.current?.stop();
        micRef.current = null;
        playbackRef.current?.stop();
        playbackRef.current = null;
        setStatus('error');
        setError(err instanceof Error ? err.message : String(err));
        setActive(false);
        setPhase('idle');
      }
    },
    [cleanup, handleServerEvent, sendWs],
  );

  return { active, status, phase, error, micLevel, liveUserTranscript, start, stop };
}
