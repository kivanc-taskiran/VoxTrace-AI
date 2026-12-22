import { useEffect, useRef } from 'react';
import {
  LogIn,
  LogOut,
  Mic,
  MicOff,
  Users,
  Video,
  VideoOff
} from 'lucide-react';
import type { PeerMediaState } from '@voxtrace/shared';
import type { RemotePeerState } from '../hooks/useWebRTCRoom';

interface VideoStageProps {
  displayName: string;
  onDisplayNameChange: (name: string) => void;
  inRoom: boolean;
  signalingState: 'connected' | 'connecting' | 'offline';
  localStream: MediaStream | null;
  mediaState: PeerMediaState;
  mediaNotice: string;
  remotePeers: RemotePeerState[];
  onJoin: () => void;
  onLeave: () => void;
  onToggleAudio: () => void;
  onToggleVideo: () => void;
}

function getInitials(name: string): string {
  return name
    .replace(/\([^)]*\)/g, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'VT';
}

function StreamVideo({ stream, muted }: { stream: MediaStream; muted?: boolean }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.srcObject = stream;
    }
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted={muted} className="peer-video" />;
}

export function VideoStage({
  displayName,
  onDisplayNameChange,
  inRoom,
  signalingState,
  localStream,
  mediaState,
  mediaNotice,
  remotePeers,
  onJoin,
  onLeave,
  onToggleAudio,
  onToggleVideo
}: VideoStageProps) {
  const hasLocalVideoTrack =
    Boolean(localStream && localStream.getVideoTracks().length > 0 && mediaState.videoEnabled);

  return (
    <section className="panel" aria-label="WebRTC Stage">
      <div className="panel-header">
        <h2 className="panel-title">
          <Users size={15} color="#22d3ee" />
          WebRTC Conference Stage
        </h2>
        <span className="badge badge-medium mono">
          {remotePeers.length + 1} {remotePeers.length === 0 ? 'Peer' : 'Peers'} · {signalingState}
        </span>
      </div>

      <div className="panel-body">
        <div className="media-notice">{mediaNotice}</div>

        <div className="stage-grid">
          {/* Local peer tile */}
          <div className={`peer-tile ${mediaState.audioEnabled ? 'speaking' : ''}`}>
            {hasLocalVideoTrack && localStream ? (
              <StreamVideo stream={localStream} muted />
            ) : (
              <div className="avatar-fallback">
                <div className="avatar-circle">{getInitials(displayName)}</div>
                <div className={`audio-wave ${mediaState.audioEnabled ? '' : 'muted'}`}>
                  <span />
                  <span />
                  <span />
                  <span />
                  <span />
                </div>
              </div>
            )}
            <div className="peer-overlay">
              <span>
                <strong>{displayName}</strong> <span style={{ color: '#64748b' }}>(You)</span>
              </span>
              <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                {mediaState.audioEnabled ? (
                  <Mic size={13} color="#34d399" />
                ) : (
                  <MicOff size={13} color="#fb7185" />
                )}
                {hasLocalVideoTrack ? (
                  <Video size={13} color="#22d3ee" />
                ) : (
                  <VideoOff size={13} color="#64748b" />
                )}
              </span>
            </div>
          </div>

          {/* Remote peer tiles */}
          {remotePeers.map((entry) => {
            const hasVideo = Boolean(
              entry.stream &&
                entry.stream.getVideoTracks().length > 0 &&
                entry.peer.mediaState.videoEnabled
            );
            return (
              <div
                key={entry.peer.peerId}
                className={`peer-tile ${entry.peer.mediaState.audioEnabled ? 'speaking' : ''}`}
              >
                {hasVideo && entry.stream ? (
                  <StreamVideo stream={entry.stream} />
                ) : (
                  <div className="avatar-fallback">
                    <div
                      className="avatar-circle"
                      style={{ background: 'linear-gradient(135deg, #6366f1 0%, #ec4899 100%)' }}
                    >
                      {getInitials(entry.peer.displayName)}
                    </div>
                    <div
                      className={`audio-wave ${entry.peer.mediaState.audioEnabled ? '' : 'muted'}`}
                    >
                      <span />
                      <span />
                      <span />
                      <span />
                      <span />
                    </div>
                  </div>
                )}
                <div className="peer-overlay">
                  <span>
                    <strong>{entry.peer.displayName}</strong>
                  </span>
                  <span className="mono" style={{ fontSize: 10, color: '#94a3b8' }}>
                    ICE: {entry.iceState}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="stage-toolbar">
        <input
          className="input"
          style={{ width: 155 }}
          aria-label="Your display name"
          value={displayName}
          onChange={(e) => onDisplayNameChange(e.target.value)}
          placeholder="Your Name"
        />

        <div className="stage-controls">
          <button
            type="button"
            className={`btn btn-icon ${mediaState.audioEnabled ? 'active' : 'muted'}`}
            onClick={onToggleAudio}
            title={mediaState.audioEnabled ? 'Mute microphone' : 'Unmute microphone'}
          >
            {mediaState.audioEnabled ? <Mic size={15} /> : <MicOff size={15} />}
          </button>

          <button
            type="button"
            className={`btn btn-icon ${mediaState.videoEnabled ? 'active' : 'muted'}`}
            onClick={onToggleVideo}
            title={mediaState.videoEnabled ? 'Disable camera' : 'Enable camera'}
          >
            {mediaState.videoEnabled ? <Video size={15} /> : <VideoOff size={15} />}
          </button>

          {inRoom ? (
            <button type="button" className="btn btn-danger" onClick={onLeave}>
              <LogOut size={14} />
              Leave Room
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={onJoin}>
              <LogIn size={14} />
              Join Room
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
