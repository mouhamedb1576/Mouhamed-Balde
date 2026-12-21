import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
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
    ? `Au sujet de « ${roomTitle} ». Touchez pour répondre.`
    : 'Touchez pour répondre dans Le Labyrinthe Kolda.';
  const options: NotificationOptions = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: `lk-call-${callId}`,
    renotify: true,
    requireInteraction: true,
    vibrate: [320, 140, 320, 140, 420],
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

export function useVoiceCall(params: {
  user: User | null;
  userProfile: UserProfile | null;
  isAdmin: boolean;
  authReady: boolean;
}) {
  const { user, userProfile, isAdmin, authReady } = params;

  const [phase, setPhase] = useState<CallPhase>('idle');
  const [peerName, setPeerName] = useState('');
  const [isPeerAdmin, setIsPeerAdmin] = useState(false);
  const [roomTitle, setRoomTitle] = useState<string | undefined>(undefined);
  const [durationSec, setDurationSec] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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
  const phaseRef = useRef<CallPhase>('idle');
  const seenCallIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  // Keep a hidden <audio> element mounted in the DOM for reliable mobile playback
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

  const finishLocally = useCallback(
    (terminalPhase: 'ended' | 'declined' | 'missed' | 'error', err?: string) => {
      teardownMedia();
      if (terminalPhase === 'error') {
        setErrorMessage(err || 'Connexion audio impossible pour le moment.');
      } else {
        setErrorMessage(null);
      }
      setPhase(terminalPhase);
      if (terminalPhase !== 'error') {
        playCallEndedChime();
        resetTimerRef.current = window.setTimeout(() => {
          activeCallRef.current = null;
          setPhase('idle');
          setDurationSec(0);
          setIsMuted(false);
          setRoomTitle(undefined);
        }, TERMINAL_RESET_MS);
      }
    },
    [teardownMedia]
  );

  const startDurationTimer = useCallback(() => {
    if (durationIntervalRef.current !== null) return;
    setDurationSec(0);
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
    (pc: RTCPeerConnection, memberUid: string, callId: string, candidateCol: 'callerCandidates' | 'calleeCandidates') => {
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
          audioEl.volume = 1.0;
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
          finishLocally(
            'error',
            'La liaison réseau mobile bloque l’appel direct. Essayez en Wi-Fi ou passez un appel téléphonique classique.'
          );
        }
      };
    },
    [user, startDurationTimer, finishLocally]
  );

  const subscribeRemoteCandidates = useCallback(
    (pc: RTCPeerConnection, memberUid: string, callId: string, remoteCol: 'callerCandidates' | 'calleeCandidates') => {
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
    } catch {
      throw new Error(
        'Accès au microphone refusé. Autorisez le micro dans les réglages du navigateur pour passer un appel vocal.'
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
    async ({ memberUid, calleeName, roomTitle: nextRoomTitle }: StartCallParams) => {
      if (!user || !memberUid || phaseRef.current !== 'idle') return;
      if (typeof RTCPeerConnection === 'undefined') {
        setPeerName(calleeName);
        setIsPeerAdmin(!isAdmin);
        setPhase('error');
        setErrorMessage('Votre appareil ne prend pas en charge les appels WebRTC.');
        return;
      }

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
      const callId = makeCallId();
      seenCallIdsRef.current.add(callId);

      setPeerName(safeCalleeName);
      setIsPeerAdmin(!isAdmin);
      setRoomTitle(safeRoomTitle);
      setErrorMessage(null);
      setIsMuted(false);
      setDurationSec(0);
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
      getMicrophoneStream,
      attachPeerHandlers,
      subscribeRemoteCandidates,
      flushPendingCandidates,
      updateCallStatus,
      finishLocally,
    ]
  );

  const acceptCall = useCallback(async () => {
    const incoming = activeCallRef.current;
    if (!user || !incoming || phaseRef.current !== 'incoming') return;
    stopCallTones();
    setPhase('connecting');
    setErrorMessage(null);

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
    getMicrophoneStream,
    attachPeerHandlers,
    subscribeRemoteCandidates,
    flushPendingCandidates,
    finishLocally,
  ]);

  const declineCall = useCallback(async () => {
    const incoming = activeCallRef.current;
    const myRole: ChatSenderRole = isAdmin ? 'admin' : 'user';
    if (incoming) {
      await updateCallStatus(incoming.memberUid, 'declined', myRole);
    }
    finishLocally('declined');
  }, [isAdmin, updateCallStatus, finishLocally]);

  const endCall = useCallback(async () => {
    const current = activeCallRef.current;
    const myRole: ChatSenderRole = isAdmin ? 'admin' : 'user';
    if (current) {
      await updateCallStatus(current.memberUid, 'ended', myRole);
    }
    finishLocally('ended');
  }, [isAdmin, updateCallStatus, finishLocally]);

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
      if (remoteAudioRef.current) {
        remoteAudioRef.current.volume = next ? 1.0 : 0.45;
      }
      return next;
    });
  }, []);

  const dismissError = useCallback(() => {
    activeCallRef.current = null;
    teardownMedia();
    setErrorMessage(null);
    setDurationSec(0);
    setIsMuted(false);
    setRoomTitle(undefined);
    setPhase('idle');
  }, [teardownMedia]);

  // Global incoming call listener (works on ANY screen inside the app!)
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
        setPeerName(rec.callerName);
        setIsPeerAdmin(rec.callerRole === 'admin');
        setRoomTitle(rec.roomTitle);
        setErrorMessage(null);
        setPhase('incoming');
        startIncomingRingtone();
        fireIncomingCallNotification(rec.callerName, rec.callId, rec.roomTitle);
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
  }, [authReady, user, isAdmin, finishLocally, dismissError]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      teardownMedia();
    };
  }, [teardownMedia]);

  return {
    phase,
    peerName,
    isPeerAdmin,
    roomTitle,
    durationSec,
    isMuted,
    isSpeakerOn,
    errorMessage,
    startCall,
    acceptCall,
    declineCall,
    endCall,
    toggleMute,
    toggleSpeaker,
    dismissError,
  };
}
