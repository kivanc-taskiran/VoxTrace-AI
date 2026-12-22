import { useCallback, useState } from 'react';
import { HeaderBar } from './components/HeaderBar';
import { IntelligenceCopilot } from './components/IntelligenceCopilot';
import { MemorySearchModal } from './components/MemorySearchModal';
import { QoSTelemetryBar } from './components/QoSTelemetryBar';
import { TranscriptPanel } from './components/TranscriptPanel';
import { VideoStage } from './components/VideoStage';
import { useIntelligenceStream } from './hooks/useIntelligenceStream';
import { useWebRTCRoom } from './hooks/useWebRTCRoom';

function getInitialRoomId(): string {
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get('room')?.trim();
  return fromUrl || 'arch-review-q3';
}

export default function App() {
  const [roomId, setRoomId] = useState<string>(getInitialRoomId);
  const [displayName, setDisplayName] = useState<string>('Kıvanç (Staff Eng)');
  const [searchOpen, setSearchOpen] = useState(false);

  const intelligence = useIntelligenceStream(roomId, `Room ${roomId}`);

  const webrtc = useWebRTCRoom({
    roomId,
    displayName,
    onRemoteTranscript: (segment) => {
      void intelligence.ingestRemoteSegment(segment);
    }
  });

  const handleRoomChange = useCallback(
    (nextRoom: string) => {
      if (webrtc.inRoom) {
        webrtc.leaveRoom();
      }
      setRoomId(nextRoom);
      const url = new URL(window.location.href);
      url.searchParams.set('room', nextRoom);
      window.history.replaceState({}, '', url.toString());
    },
    [webrtc]
  );

  const handleSubmitUtterance = useCallback(
    async (speaker: string, text: string) => {
      const segment = await intelligence.addTranscriptAndAnalyze(speaker, text);
      webrtc.broadcastTranscript(segment);
    },
    [intelligence, webrtc]
  );

  return (
    <div className="app-shell">
      <HeaderBar
        roomId={roomId}
        onRoomIdChange={handleRoomChange}
        serverOnline={intelligence.serverOnline}
        engineMode={intelligence.serverEngineMode}
        isStreaming={intelligence.isStreaming}
        onOpenSearch={() => setSearchOpen(true)}
        onExportMarkdown={() => void intelligence.exportMarkdownMinutes()}
      />

      <QoSTelemetryBar qos={webrtc.qos} rttHistory={webrtc.rttHistory} />

      <main className="workspace-grid">
        <VideoStage
          displayName={displayName}
          onDisplayNameChange={setDisplayName}
          inRoom={webrtc.inRoom}
          signalingState={webrtc.signalingState}
          localStream={webrtc.localStream}
          mediaState={webrtc.mediaState}
          mediaNotice={webrtc.mediaNotice}
          remotePeers={webrtc.remotePeers}
          onJoin={() => void webrtc.joinRoom()}
          onLeave={webrtc.leaveRoom}
          onToggleAudio={webrtc.toggleAudio}
          onToggleVideo={webrtc.toggleVideo}
        />

        <TranscriptPanel
          defaultSpeaker={displayName}
          transcripts={intelligence.transcripts}
          demoRunning={intelligence.demoRunning}
          demoProgress={intelligence.demoProgress}
          onSubmitUtterance={handleSubmitUtterance}
          onRunDemo={() =>
            void intelligence.runArchitectureDemo((seg) => webrtc.broadcastTranscript(seg))
          }
          onStopDemo={intelligence.stopDemo}
        />

        <IntelligenceCopilot
          insight={intelligence.insight}
          streamingSummary={intelligence.streamingSummary}
          isStreaming={intelligence.isStreaming}
          streamEventsCount={intelligence.streamEventsCount}
          onToggleActionItem={(id, status) => void intelligence.toggleActionItem(id, status)}
        />
      </main>

      <MemorySearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        savedMeetings={intelligence.savedMeetings}
        onSearch={intelligence.searchMemory}
        onSelectMeeting={handleRoomChange}
      />
    </div>
  );
}
