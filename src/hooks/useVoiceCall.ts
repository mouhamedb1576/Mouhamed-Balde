import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  COORDINATOR_WHATSAPP_LOCAL,
  type ChatSenderRole,
  type UserProfile,
  type VoiceCallRecord,
  type VoiceCallStatus,
} from '../types';
import {
  playCallConnectedChime,
  playCallEndedChime,
  startIncomingRingtone,
  startOutgoingRingtone,
  stopCallTones,
} from '../utils/callAudio';
import { formatPhoneDisplay, isValidPhone } from '../utils/whatsapp';

export type CallPhase =
  | 'idle'
  | 'outgoing'
  | 'incoming'
  | 'connecting'
  | 'active'
  | 'ended'
  | 'declined'
  | 'missed'
  | 'error';

export interface StartCallParams {
  memberUid: string;
  calleeName: string;
  roomTitle?: string;
  neighborhood?: string;
  fallbackPhone?: string;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

const OUTGOING_TIMEOUT_MS = 35_000;
const STALE_RINGING_MAX_AGE_MS = 45_000;
const TERMINAL_RESET_MS = 2_000;

function makeCallId(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `call_${Date.now()}_${hex}`;
}

function formatDurationShort(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function toRecord(data: Record<string, unknown>, fallbackMemberUid: string): VoiceCallRecord {
  const createdTs = data.createdAt as Timestamp | undefined;
  const updatedTs = data.updatedAt as Timestamp | undefined;
  const endedTs = data.endedAt as Timestamp | undefined;
  return {
    callId: String(data.callId ?? ''),
    memberUid: String(data.memberUid ?? fallbackMemberUid),
    callerUid: String(data.callerUid ?? ''),
    callerRole: (data.callerRole as ChatSenderRole) || 'user',
    callerName: String(data.callerName ?? 'Membre'),
    calleeName: String(data.calleeName ?? 'Interlocuteur'),
    status: (data.status as VoiceCallStatus) || 'ended',
    offerSdp: String(data.offerSdp ?? ''),
    answerSdp: data.answerSdp ? String(data.answerSdp) : undefined,
    roomTitle: data.roomTitle ? String(data.roomTitle) : undefined,
    endedByRole: data.endedByRole ? (data.endedByRole as ChatSenderRole) : undefined,
    createdAtMs:
      createdTs && typeof createdTs.toMillis === 'function' ? createdTs.toMillis() : Date.now(),
    updatedAtMs:
      updatedTs && typeof updatedTs.toMillis === 'function' ? updatedTs.toMillis() : undefined,
    endedAtMs:
      endedTs && typeof endedTs.toMillis === 'function' ? endedTs.toMillis() : undefined,
  };
}

function fireIncomingCallNotification(callerName: string, callId: string, roomTitle?: string) {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
  if (Notification.permission !== 'granted') return;
  const title = `Appel vocal entrant · ${callerName}`;
  const body = roomTitle
    ? `Au sujet de « ${roomTitle} ». Touchez pour répondre ou refuser.`
    : 'Touchez pour répondre dans Le Labyrinthe Kolda.';
  const origin = window.location?.origin || '';
  const options = {
    body,
    icon: origin ? `${origin}/notif-icon-192.png` : '/notif-icon-192.png',
    badge: origin ? `${origin}/notif-badge-96.png` : '/notif-badge-96.png',
    tag: `lk-call-${callId}`,
    renotify: true,
    requireInteraction: true,
    vibrate: [320, 140, 320, 140, 420],
    actions: [
      { action: 'answer', title: 'Répondre' },
      { action: 'decline', title: 'Raccrocher' },
    ],
    data: { url: '/', callId },
  } as NotificationOptions;

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then((reg) => reg.showNotification(title, options))
      .catch(() => {
        try {
          new Notification(title, options);
        } catch {
          // Ignore browser restriction
        }
      });
  } else {
    try {
      new Notification(title, options);
    } catch {
      // Ignore browser restriction
    }
  }
}

function dismissIncomingCallNotification(callId?: string) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.ready
    .then((reg) => reg.getNotifications(callId ? { tag: `lk-call-${callId}` } : undefined))
    .then((list) => {
      list.forEach((n) => {
        if (!callId || n.tag.startsWith('lk-call-')) {
          n.close();
        }
      });
    })
    .catch(() => undefined);
}

export function useVoiceCall(params: {
  user: User | null;
  userProfile: UserProfile | null;
  isAdmin: boolean;
  authReady: boolean;
}) {
  const { user, userProfile, isAdmin, authReady } = params;

  const [phase, setPhase] = useState<CallPhase>('idle');
  const [incomingExpanded, setIncomingExpanded] = useState(false);
  const [peerName, setPeerName] = useState('');
  const [isPeerAdmin, setIsPeerAdmin] = useState(false);
  const [roomTitle, setRoomTitle] = useState<string | undefined>(undefined);
  const [durationSec, setDurationSec] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fallbackPhone, setFallbackPhone] = useState<string | null>(null);
  const [lastCallTarget, setLastCallTarget] = useState<StartCallParams | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const activeCallRef = useRef<VoiceCallRecord | null>(null);
  const activeCallUnsubRef = useRef<Unsubscribe | null>(null);
  const remoteCandUnsubRef = useRef<Unsubscribe | null>(null);
  const outgoingTimerRef = useRef<number | null>(null);
  const resetTimerRef = useRef<number | null>(null);
  const durationIntervalRef = useRef<number | null>(null);
  const durationSecRef = useRef<number>(0);
  const phaseRef = useRef<CallPhase>('idle');
  const seenCallIdsRef = useRef<Set<string>>(new Set());
  const loggedCallIdsRef = useRef<Set<string>>(new Set());
  const activeTargetRef = useRef<StartCallParams | null>(null);
  const isSpeakerOnRef = useRef<boolean>(false);
  const pendingNotifActionRef = useRef<{ callId: string; action: 'open' | 'answer' | 'decline' } | null>(null);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    isSpeakerOnRef.current = isSpeakerOn;
  }, [isSpeakerOn]);

  useEffect(() => {
    durationSecRef.current = durationSec;
  }, [durationSec]);

  // Hidden <audio> element for reliable mobile audio output
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const audio = document.createElement('audio');
    audio.autoplay = true;
    audio.setAttribute('playsinline', 'true');
    audio.style.display = 'none';
    document.body.appendChild(audio);
    remoteAudioRef.current = audio;
    return () => {
      audio.pause();
      audio.srcObject = null;
      audio.remove();
      remoteAudioRef.current = null;
    };
  }, []);

  const clearTimers = useCallback(() => {
    if (outgoingTimerRef.current !== null) {
      window.clearTimeout(outgoingTimerRef.current);
      outgoingTimerRef.current = null;
    }
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    if (durationIntervalRef.current !== null) {
      window.clearInterval(durationIntervalRef.current);
      durationIntervalRef.current = null;
    }
  }, []);

  const teardownMedia = useCallback(() => {
    stopCallTones();
    clearTimers();
    if (activeCallUnsubRef.current) {
      activeCallUnsubRef.current();
      activeCallUnsubRef.current = null;
    }
    if (remoteCandUnsubRef.current) {
      remoteCandUnsubRef.current();
      remoteCandUnsubRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // Ignore close errors
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore
        }
      });
      localStreamRef.current = null;
    }
    if (remoteAudioRef.current) {
      try {
        remoteAudioRef.current.pause();
        remoteAudioRef.current.srcObject = null;
      } catch {
        // Ignore
      }
    }
    pendingCandidatesRef.current = [];
  }, [clearTimers]);

  // Write a real call event message into the conversation thread so the other party
  // gets an instant unread alert, toast, notification, and 1-tap "Rappeler" button.
  const logCallEventInConversation = useCallback(
    async (opts: {
      callId: string;
      memberUid: string;
      memberName: string;
      neighborhood?: string;
      senderRole: ChatSenderRole;
      senderName: string;
      text: string;
      roomTitle?: string;
    }) => {
      if (!user || !opts.callId || loggedCallIdsRef.current.has(opts.callId)) return;
      loggedCallIdsRef.current.add(opts.callId);

      try {
        const convRef = doc(db, 'conversations', opts.memberUid);
        const msgRef = doc(collection(db, 'conversations', opts.memberUid, 'messages'));
        const existingSnap = await getDoc(convRef);
        const batch = writeBatch(db);
        const safeText = opts.text.slice(0, 1000);
        const safePreview = opts.text.slice(0, 200);
        const safeRoomTitle = (opts.roomTitle || '').slice(0, 120);
        const safeUserName = (opts.memberName || 'Membre').slice(0, 80);
        const safeNeighborhood = (opts.neighborhood || 'Kolda').slice(0, 80);

        if (!existingSnap.exists()) {
          batch.set(convRef, {
            userUid: opts.memberUid,
            userName: safeUserName,
            userNeighborhood: safeNeighborhood,
            lastRoomId: '',
            lastRoomTitle: safeRoomTitle,
            lastMessageText: safePreview,
            lastSenderRole: opts.senderRole,
            unreadForAdmin: opts.senderRole === 'user' ? 1 : 0,
            unreadForUser: opts.senderRole === 'admin' ? 1 : 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            lastMessageAt: serverTimestamp(),
          });
        } else if (opts.senderRole === 'user') {
          batch.update(convRef, {
            userName: safeUserName,
            userNeighborhood: safeNeighborhood,
            ...(safeRoomTitle ? { lastRoomTitle: safeRoomTitle } : {}),
            lastMessageText: safePreview,
            lastSenderRole: 'user',
            unreadForAdmin: increment(1),
            lastMessageAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.update(convRef, {
            ...(safeRoomTitle ? { lastRoomTitle: safeRoomTitle } : {}),
            lastMessageText: safePreview,
            lastSenderRole: 'admin',
            unreadForUser: increment(1),
            lastMessageAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        batch.set(msgRef, {
          conversationId: opts.memberUid,
          senderUid: user.uid,
          senderRole: opts.senderRole,
          senderName: opts.senderName.slice(0, 80),
          text: safeText,
          roomId: '',
          roomTitle: safeRoomTitle,
          messageType: 'text',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await batch.commit();
      } catch {
        // Never break call UI teardown if logging fails
      }
    },
    [user]
  );

  // Resolve official fallback phone number for WhatsApp / normal phone call suggestions:
  // - Member calling Admin -> always official coordinator number (77 938 52 43)
  // - Admin calling Member -> member's saved phone in /users/{memberUid} (admin-only read)
  //   or optionalFallbackPhone supplied from roomPrivateContacts.
  const resolveFallbackPhone = useCallback(
    async (memberUid: string, supplied?: string) => {
      if (!isAdmin) {
        setFallbackPhone(COORDINATOR_WHATSAPP_LOCAL);
        return;
      }
      if (supplied && isValidPhone(supplied)) {
        setFallbackPhone(formatPhoneDisplay(supplied));
        return;
      }
      try {
        const snap = await getDoc(doc(db, 'users', memberUid));
        if (snap.exists()) {
          const rawPhone = String(snap.data()?.phone ?? '').trim();
          if (rawPhone && isValidPhone(rawPhone)) {
            setFallbackPhone(formatPhoneDisplay(rawPhone));
            return;
          }
        }
      } catch {
        // Ignore lookup errors
      }
      setFallbackPhone(null);
    },
    [isAdmin]
  );

  const finishLocally = useCallback(
    (terminalPhase: 'ended' | 'declined' | 'missed' | 'error', err?: string) => {
      dismissIncomingCallNotification(activeCallRef.current?.callId);
      teardownMedia();
      if (terminalPhase === 'error') {
        setErrorMessage(err || 'Connexion audio impossible pour le moment.');
      } else {
        setErrorMessage(null);
      }
      setPhase(terminalPhase);
      setIncomingExpanded(false);

      // Keep modal open on missed / declined / error so the user can choose
      // WhatsApp, normal phone call, or Retry!
      if (terminalPhase === 'ended') {
        playCallEndedChime();
        resetTimerRef.current = window.setTimeout(() => {
          activeCallRef.current = null;
          setPhase('idle');
          setDurationSec(0);
          setIsMuted(false);
          setIsSpeakerOn(false);
          setRoomTitle(undefined);
          setFallbackPhone(null);
        }, TERMINAL_RESET_MS);
      } else if (terminalPhase === 'declined' || terminalPhase === 'missed') {
        playCallEndedChime();
      }
    },
    [teardownMedia]
  );

  const startDurationTimer = useCallback(() => {
    if (durationIntervalRef.current !== null) return;
    setDurationSec(0);
    durationSecRef.current = 0;
    durationIntervalRef.current = window.setInterval(() => {
      setDurationSec((prev) => prev + 1);
    }, 1000);
  }, []);

  const flushPendingCandidates = useCallback(async (pc: RTCPeerConnection) => {
    if (!pc.remoteDescription) return;
    const queued = [...pendingCandidatesRef.current];
    pendingCandidatesRef.current = [];
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale candidate errors
      }
    }
  }, []);

  const attachPeerHandlers = useCallback(
    (
      pc: RTCPeerConnection,
      memberUid: string,
      callId: string,
      candidateCol: 'callerCandidates' | 'calleeCandidates'
    ) => {
      pc.onicecandidate = (event) => {
        if (!event.candidate || !user) return;
        const payload = event.candidate.toJSON();
        if (!payload.candidate) return;
        addDoc(collection(db, 'voiceCalls', memberUid, candidateCol), {
          callId,
          candidate: payload.candidate.slice(0, 2048),
          sdpMid: (payload.sdpMid || '0').slice(0, 64),
          sdpMLineIndex:
            typeof payload.sdpMLineIndex === 'number' &&
            payload.sdpMLineIndex >= 0 &&
            payload.sdpMLineIndex <= 10
              ? payload.sdpMLineIndex
              : 0,
          createdAt: serverTimestamp(),
        }).catch(() => undefined);
      };

      pc.ontrack = (event) => {
        const audioEl = remoteAudioRef.current;
        if (!audioEl) return;
        const [stream] = event.streams;
        if (stream) {
          audioEl.srcObject = stream;
          audioEl.volume = isSpeakerOnRef.current ? 1.0 : 0.9;
          audioEl.play().catch(() => undefined);
        }
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        if (state === 'connected') {
          stopCallTones();
          if (outgoingTimerRef.current !== null) {
            window.clearTimeout(outgoingTimerRef.current);
            outgoingTimerRef.current = null;
          }
          setPhase('active');
          playCallConnectedChime();
          startDurationTimer();
        } else if (state === 'failed') {
          void resolveFallbackPhone(memberUid, activeTargetRef.current?.fallbackPhone);
          finishLocally(
            'error',
            'La liaison réseau bloque l’appel direct. Vous pouvez appeler par WhatsApp ou via le réseau téléphonique normal.'
          );
        }
      };
    },
    [user, startDurationTimer, finishLocally, resolveFallbackPhone]
  );

  const subscribeRemoteCandidates = useCallback(
    (
      pc: RTCPeerConnection,
      memberUid: string,
      callId: string,
      remoteCol: 'callerCandidates' | 'calleeCandidates'
    ) => {
      if (remoteCandUnsubRef.current) {
        remoteCandUnsubRef.current();
      }
      const q = query(
        collection(db, 'voiceCalls', memberUid, remoteCol),
        where('callId', '==', callId)
      );
      remoteCandUnsubRef.current = onSnapshot(
        q,
        (snap) => {
          snap.docChanges().forEach((change) => {
            if (change.type !== 'added') return;
            const data = change.doc.data();
            const init: RTCIceCandidateInit = {
              candidate: String(data.candidate ?? ''),
              sdpMid: String(data.sdpMid ?? '0'),
              sdpMLineIndex:
                typeof data.sdpMLineIndex === 'number' ? data.sdpMLineIndex : 0,
            };
            if (!init.candidate) return;
            if (pc.remoteDescription) {
              pc.addIceCandidate(new RTCIceCandidate(init)).catch(() => undefined);
            } else {
              pendingCandidatesRef.current.push(init);
            }
          });
        },
        () => undefined
      );
    },
    []
  );

  const getMicrophoneStream = useCallback(async (): Promise<MediaStream> => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Votre navigateur ne prend pas en charge l’appel vocal direct.');
    }
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    } catch (err) {
      const errName =
        typeof err === 'object' && err !== null && 'name' in err
          ? String((err as { name: unknown }).name)
          : '';
      if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        throw new Error(
          'Aucun microphone détecté sur cet appareil. Branchez un micro ou un kit écouteurs, ou utilisez WhatsApp / l’appel normal.'
        );
      }
      if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        throw new Error(
          'Le microphone est déjà utilisé par une autre application. Fermez-la puis appuyez sur Réessayer.'
        );
      }
      throw new Error(
        'Accès au microphone refusé. Autorisez le micro dans votre navigateur ou les réglages du PC, puis appuyez sur Réessayer.'
      );
    }
  }, []);

  const updateCallStatus = useCallback(
    async (memberUid: string, status: VoiceCallStatus, role: ChatSenderRole) => {
      try {
        await updateDoc(doc(db, 'voiceCalls', memberUid), {
          status,
          endedByRole: role,
          endedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore if doc already updated/removed
      }
    },
    []
  );

  const startCall = useCallback(
    async (target: StartCallParams) => {
      const { memberUid, calleeName, roomTitle: nextRoomTitle, neighborhood, fallbackPhone: suppliedPhone } = target;
      if (!user || !memberUid) return;
      if (phaseRef.current !== 'idle' && phaseRef.current !== 'missed' && phaseRef.current !== 'declined' && phaseRef.current !== 'error') {
        return;
      }

      teardownMedia();
      activeTargetRef.current = target;
      setLastCallTarget(target);

      const myRole: ChatSenderRole = isAdmin ? 'admin' : 'user';
      const myName = isAdmin
        ? 'Le Labyrinthe Kolda'
        : (userProfile
            ? `${userProfile.firstName} ${userProfile.lastName}`.trim()
            : user.displayName || 'Membre'
          ).slice(0, 80);

      const safeCalleeName = (calleeName || (isAdmin ? 'Membre' : 'Le Labyrinthe Kolda')).slice(
        0,
        80
      );
      const safeRoomTitle = nextRoomTitle ? nextRoomTitle.slice(0, 120) : undefined;
      const resolvedMemberName = isAdmin ? safeCalleeName : myName;
      const resolvedNeighborhood = neighborhood || userProfile?.neighborhood || 'Kolda';

      setPeerName(safeCalleeName);
      setIsPeerAdmin(!isAdmin);
      setRoomTitle(safeRoomTitle);
      setErrorMessage(null);
      setIsMuted(false);
      setIsSpeakerOn(false);
      setIncomingExpanded(false);
      setDurationSec(0);
      durationSecRef.current = 0;

      // Pre-resolve official fallback number immediately so WhatsApp/Tel buttons are ready on failure
      void resolveFallbackPhone(memberUid, suppliedPhone);

      if (typeof RTCPeerConnection === 'undefined') {
        setPhase('error');
        setErrorMessage(
          'Votre appareil ne prend pas en charge l’appel vocal intégré. Utilisez WhatsApp ou l’appel normal ci-dessous.'
        );
        return;
      }

      const callId = makeCallId();
      seenCallIdsRef.current.add(callId);
      setPhase('outgoing');

      try {
        const stream = await getMicrophoneStream();
        localStreamRef.current = stream;

        const pc = new RTCPeerConnection(RTC_CONFIG);
        pcRef.current = pc;
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        attachPeerHandlers(pc, memberUid, callId, 'callerCandidates');

        const offer = await pc.createOffer({ offerToReceiveAudio: true });
        await pc.setLocalDescription(offer);

        const payload: Record<string, unknown> = {
          callId,
          memberUid,
          callerUid: user.uid,
          callerRole: myRole,
          callerName: myName,
          calleeName: safeCalleeName,
          status: 'ringing',
          offerSdp: (offer.sdp || '').slice(0, 25000),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (safeRoomTitle) {
          payload.roomTitle = safeRoomTitle;
        }

        await setDoc(doc(db, 'voiceCalls', memberUid), payload);

        activeCallRef.current = {
          callId,
          memberUid,
          callerUid: user.uid,
          callerRole: myRole,
          callerName: myName,
          calleeName: safeCalleeName,
          status: 'ringing',
          offerSdp: offer.sdp || '',
          roomTitle: safeRoomTitle,
          createdAtMs: Date.now(),
        };

        startOutgoingRingtone();
        subscribeRemoteCandidates(pc, memberUid, callId, 'calleeCandidates');

        outgoingTimerRef.current = window.setTimeout(() => {
          if (phaseRef.current === 'outgoing' && activeCallRef.current?.callId === callId) {
            void updateCallStatus(memberUid, 'missed', myRole);
            void logCallEventInConversation({
              callId,
              memberUid,
              memberName: resolvedMemberName,
              neighborhood: resolvedNeighborhood,
              senderRole: myRole,
              senderName: myName,
              text: '📞 Appel vocal manqué',
              roomTitle: safeRoomTitle,
            });
            finishLocally('missed');
          }
        }, OUTGOING_TIMEOUT_MS);

        if (activeCallUnsubRef.current) {
          activeCallUnsubRef.current();
        }
        activeCallUnsubRef.current = onSnapshot(
          doc(db, 'voiceCalls', memberUid),
          (snap) => {
            if (!snap.exists()) return;
            const rec = toRecord(snap.data() as Record<string, unknown>, memberUid);
            if (rec.callId !== callId) return;

            if (rec.status === 'active' && rec.answerSdp && !pc.remoteDescription) {
              stopCallTones();
              setPhase('connecting');
              pc.setRemoteDescription(
                new RTCSessionDescription({ type: 'answer', sdp: rec.answerSdp })
              )
                .then(() => flushPendingCandidates(pc))
                .catch(() =>
                  finishLocally('error', 'Impossible d’établir la connexion audio.')
                );
            } else if (rec.status === 'declined') {
              finishLocally('declined');
            } else if (rec.status === 'missed') {
              finishLocally('missed');
            } else if (rec.status === 'ended' && phaseRef.current !== 'ended') {
              finishLocally('ended');
            }
          },
          () => undefined
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Impossible de démarrer l’appel vocal.';
        finishLocally('error', msg);
      }
    },
    [
      user,
      isAdmin,
      userProfile,
      teardownMedia,
      resolveFallbackPhone,
      getMicrophoneStream,
      attachPeerHandlers,
      subscribeRemoteCandidates,
      flushPendingCandidates,
      updateCallStatus,
      logCallEventInConversation,
      finishLocally,
    ]
  );

  const acceptCall = useCallback(async () => {
    const incoming = activeCallRef.current;
    if (!user || !incoming || phaseRef.current !== 'incoming') return;
    dismissIncomingCallNotification(incoming.callId);
    stopCallTones();
    setIncomingExpanded(true);
    setIsSpeakerOn(false);
    setPhase('connecting');
    setErrorMessage(null);

    void resolveFallbackPhone(incoming.memberUid);

    try {
      const stream = await getMicrophoneStream();
      localStreamRef.current = stream;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      attachPeerHandlers(pc, incoming.memberUid, incoming.callId, 'calleeCandidates');
      subscribeRemoteCandidates(pc, incoming.memberUid, incoming.callId, 'callerCandidates');

      await pc.setRemoteDescription(
        new RTCSessionDescription({ type: 'offer', sdp: incoming.offerSdp })
      );
      await flushPendingCandidates(pc);

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      await updateDoc(doc(db, 'voiceCalls', incoming.memberUid), {
        status: 'active',
        answerSdp: (answer.sdp || '').slice(0, 25000),
        updatedAt: serverTimestamp(),
      });

      if (activeCallUnsubRef.current) {
        activeCallUnsubRef.current();
      }
      activeCallUnsubRef.current = onSnapshot(
        doc(db, 'voiceCalls', incoming.memberUid),
        (snap) => {
          if (!snap.exists()) return;
          const rec = toRecord(snap.data() as Record<string, unknown>, incoming.memberUid);
          if (rec.callId !== incoming.callId) return;
          if (rec.status === 'ended' && phaseRef.current !== 'ended') {
            finishLocally('ended');
          } else if (rec.status === 'missed' && phaseRef.current !== 'missed') {
            finishLocally('missed');
          }
        },
        () => undefined
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Impossible de décrocher l’appel vocal.';
      finishLocally('error', msg);
    }
  }, [
    user,
    resolveFallbackPhone,
    getMicrophoneStream,
    attachPeerHandlers,
    subscribeRemoteCandidates,
    flushPendingCandidates,
    finishLocally,
  ]);

  const declineCall = useCallback(async () => {
    const incoming = activeCallRef.current;
    const myRole: ChatSenderRole = isAdmin ? 'admin' : 'user';
    const myName = isAdmin
      ? 'Le Labyrinthe Kolda'
      : (userProfile
          ? `${userProfile.firstName} ${userProfile.lastName}`.trim()
          : user?.displayName || 'Membre'
        ).slice(0, 80);

    if (incoming) {
      await updateCallStatus(incoming.memberUid, 'declined', myRole);
      void logCallEventInConversation({
        callId: incoming.callId,
        memberUid: incoming.memberUid,
        memberName: incoming.callerRole === 'user' ? incoming.callerName : myName,
        senderRole: myRole,
        senderName: myName,
        text: '📞 Appel vocal refusé',
        roomTitle: incoming.roomTitle,
      });
    }
    finishLocally('ended');
  }, [isAdmin, user, userProfile, updateCallStatus, logCallEventInConversation, finishLocally]);

  const endCall = useCallback(async () => {
    const current = activeCallRef.current;
    const currentPhase = phaseRef.current;
    const myRole: ChatSenderRole = isAdmin ? 'admin' : 'user';
    const myName = isAdmin
      ? 'Le Labyrinthe Kolda'
      : (userProfile
          ? `${userProfile.firstName} ${userProfile.lastName}`.trim()
          : user?.displayName || 'Membre'
        ).slice(0, 80);

    if (current) {
      const wasOutgoingUnanswered =
        currentPhase === 'outgoing' && current.callerUid === user?.uid;
      const finalStatus: VoiceCallStatus = wasOutgoingUnanswered ? 'missed' : 'ended';
      await updateCallStatus(current.memberUid, finalStatus, myRole);

      if (wasOutgoingUnanswered) {
        void logCallEventInConversation({
          callId: current.callId,
          memberUid: current.memberUid,
          memberName: isAdmin ? current.calleeName : myName,
          neighborhood: activeTargetRef.current?.neighborhood || userProfile?.neighborhood || 'Kolda',
          senderRole: myRole,
          senderName: myName,
          text: '📞 Appel vocal manqué',
          roomTitle: current.roomTitle,
        });
      } else if (current.callerUid === user?.uid && durationSecRef.current > 0) {
        void logCallEventInConversation({
          callId: current.callId,
          memberUid: current.memberUid,
          memberName: isAdmin ? current.calleeName : myName,
          neighborhood: activeTargetRef.current?.neighborhood || userProfile?.neighborhood || 'Kolda',
          senderRole: myRole,
          senderName: myName,
          text: `📞 Appel vocal · ${formatDurationShort(durationSecRef.current)}`,
          roomTitle: current.roomTitle,
        });
      }
    }
    finishLocally('ended');
  }, [isAdmin, user, userProfile, updateCallStatus, logCallEventInConversation, finishLocally]);

  const retryCall = useCallback(() => {
    if (!lastCallTarget) return;
    void startCall(lastCallTarget);
  }, [lastCallTarget, startCall]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (localStreamRef.current) {
        localStreamRef.current.getAudioTracks().forEach((track) => {
          track.enabled = !next;
        });
      }
      return next;
    });
  }, []);

  const toggleSpeaker = useCallback(() => {
    setIsSpeakerOn((prev) => {
      const next = !prev;
      const audioEl = remoteAudioRef.current as
        | (HTMLAudioElement & { setSinkId?: (sinkId: string) => Promise<void> })
        | null;
      if (audioEl) {
        audioEl.volume = next ? 1.0 : 0.9;
        if (typeof audioEl.setSinkId === 'function' && navigator.mediaDevices?.enumerateDevices) {
          navigator.mediaDevices
            .enumerateDevices()
            .then((devices) => {
              const outputs = devices.filter((d) => d.kind === 'audiooutput');
              if (outputs.length === 0) return;
              const target = next
                ? outputs.find((d) => /speaker|haut|default/i.test(d.label)) || outputs[0]
                : outputs.find((d) => /earpiece|head|bluetooth|communications/i.test(d.label)) ||
                  outputs[0];
              if (target?.deviceId) {
                return audioEl.setSinkId?.(target.deviceId);
              }
              return undefined;
            })
            .catch(() => undefined);
        }
      }
      return next;
    });
  }, []);

  const expandIncoming = useCallback(() => {
    setIncomingExpanded(true);
  }, []);

  const dismissError = useCallback(() => {
    dismissIncomingCallNotification(activeCallRef.current?.callId);
    activeCallRef.current = null;
    activeTargetRef.current = null;
    teardownMedia();
    setErrorMessage(null);
    setFallbackPhone(null);
    setDurationSec(0);
    durationSecRef.current = 0;
    setIsMuted(false);
    setIsSpeakerOn(false);
    setIncomingExpanded(false);
    setRoomTitle(undefined);
    setPhase('idle');
  }, [teardownMedia]);

  // Listen for Service Worker notification clicks / Answer & Decline actions
  // and URL launch parameters (?callId=...&callAction=...) when opened from background.
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleNotificationAction = (
      callId: string,
      action: 'open' | 'answer' | 'decline'
    ) => {
      if (!callId) return;
      dismissIncomingCallNotification(callId);
      const current = activeCallRef.current;
      if (current && current.callId === callId && phaseRef.current === 'incoming') {
        if (action === 'answer') {
          void acceptCall();
        } else if (action === 'decline') {
          void declineCall();
        } else {
          setIncomingExpanded(true);
        }
        return;
      }
      pendingNotifActionRef.current = { callId, action };
    };

    try {
      const url = new URL(window.location.href);
      const qCallId = url.searchParams.get('callId');
      const qAction = url.searchParams.get('callAction') as
        | 'open'
        | 'answer'
        | 'decline'
        | null;
      if (qCallId && qAction) {
        handleNotificationAction(qCallId, qAction);
        url.searchParams.delete('callId');
        url.searchParams.delete('callAction');
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // Ignore malformed URL
    }

    if (!('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as
        | { type?: string; callId?: string; action?: string }
        | undefined;
      if (!data || data.type !== 'VOICE_CALL_ACTION' || !data.callId) return;
      const act: 'open' | 'answer' | 'decline' =
        data.action === 'answer'
          ? 'answer'
          : data.action === 'decline'
          ? 'decline'
          : 'open';
      handleNotificationAction(data.callId, act);
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    };
  }, [acceptCall, declineCall]);

  const acceptCallRef = useRef(acceptCall);
  acceptCallRef.current = acceptCall;
  const declineCallRef = useRef(declineCall);
  declineCallRef.current = declineCall;

  // Global incoming call listener (works on ANY screen inside the app)
  useEffect(() => {
    if (!authReady || !user) {
      if (phaseRef.current !== 'idle') {
        dismissError();
      }
      return;
    }

    const handleIncomingCandidate = (rec: VoiceCallRecord) => {
      if (!rec.callId || rec.callerUid === user.uid) return;
      const ageMs = Date.now() - (rec.createdAtMs || 0);
      if (rec.status === 'ringing' && ageMs < STALE_RINGING_MAX_AGE_MS) {
        if (seenCallIdsRef.current.has(rec.callId)) return;
        if (phaseRef.current !== 'idle') return;
        seenCallIdsRef.current.add(rec.callId);
        activeCallRef.current = rec;
        const incomingTarget: StartCallParams = {
          memberUid: rec.memberUid,
          calleeName: rec.callerName,
          roomTitle: rec.roomTitle,
        };
        activeTargetRef.current = incomingTarget;
        setLastCallTarget(incomingTarget);
        setPeerName(rec.callerName);
        setIsPeerAdmin(rec.callerRole === 'admin');
        setRoomTitle(rec.roomTitle);
        setErrorMessage(null);
        setIsSpeakerOn(false);

        const pending = pendingNotifActionRef.current;
        const isBackgrounded =
          typeof document !== 'undefined' && document.visibilityState !== 'visible';
        setIncomingExpanded(isBackgrounded || (pending?.callId === rec.callId && pending.action === 'open'));
        setPhase('incoming');
        startIncomingRingtone();
        fireIncomingCallNotification(rec.callerName, rec.callId, rec.roomTitle);
        void resolveFallbackPhone(rec.memberUid);

        if (pending && pending.callId === rec.callId) {
          pendingNotifActionRef.current = null;
          if (pending.action === 'answer') {
            window.setTimeout(() => void acceptCallRef.current(), 60);
          } else if (pending.action === 'decline') {
            window.setTimeout(() => void declineCallRef.current(), 60);
          }
        }
      } else if (
        phaseRef.current === 'incoming' &&
        activeCallRef.current?.callId === rec.callId &&
        rec.status !== 'ringing'
      ) {
        finishLocally(
          rec.status === 'missed'
            ? 'missed'
            : rec.status === 'declined'
            ? 'declined'
            : 'ended'
        );
      }
    };

    if (isAdmin) {
      const q = query(
        collection(db, 'voiceCalls'),
        where('status', '==', 'ringing'),
        limit(10)
      );
      const unsub = onSnapshot(
        q,
        (snap) => {
          snap.docs.forEach((d) => {
            const rec = toRecord(d.data() as Record<string, unknown>, d.id);
            handleIncomingCandidate(rec);
          });
          if (
            phaseRef.current === 'incoming' &&
            activeCallRef.current &&
            !snap.docs.some(
              (d) => d.data()?.callId === activeCallRef.current?.callId
            )
          ) {
            finishLocally('missed');
          }
        },
        () => undefined
      );
      return unsub;
    }

    const unsub = onSnapshot(
      doc(db, 'voiceCalls', user.uid),
      (snap) => {
        if (!snap.exists()) return;
        const rec = toRecord(snap.data() as Record<string, unknown>, user.uid);
        handleIncomingCandidate(rec);
      },
      () => undefined
    );
    return unsub;
  }, [authReady, user, isAdmin, resolveFallbackPhone, finishLocally, dismissError]);

  useEffect(() => {
    return () => {
      teardownMedia();
    };
  }, [teardownMedia]);

  return {
    phase,
    incomingExpanded,
    peerName,
    isPeerAdmin,
    roomTitle,
    durationSec,
    isMuted,
    isSpeakerOn,
    errorMessage,
    fallbackPhone,
    canRetry: Boolean(lastCallTarget),
    startCall,
    retryCall,
    acceptCall,
    declineCall,
    endCall,
    toggleMute,
    toggleSpeaker,
    expandIncoming,
    dismissError,
  };
}
