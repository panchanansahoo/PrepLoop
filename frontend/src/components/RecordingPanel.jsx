import { useState, useRef, useEffect } from 'react';
import { Video, Mic, Square, Play, Pause, RotateCcw, Download, X } from 'lucide-react';
import './RecordingPanel.css';

export default function RecordingPanel({ onClose }) {
    const [recording, setRecording] = useState(false);
    const [paused, setPaused] = useState(false);
    const [mediaBlob, setMediaBlob] = useState(null);
    const [mediaUrl, setMediaUrl] = useState(null);
    const [duration, setDuration] = useState(0);
    const [recordingType, setRecordingType] = useState(null); // 'video' | 'audio'
    const [permissionError, setPermissionError] = useState(null);

    const mediaRecorderRef = useRef(null);
    const streamRef = useRef(null);
    const mediaUrlRef = useRef(null);
    const isMountedRef = useRef(true);
    const chunksRef = useRef([]);
    const previewRef = useRef(null);
    const timerRef = useRef(null);

    const startRecording = async (type) => {
        try {
            setPermissionError(null);
            const constraints = type === 'video'
                ? { video: true, audio: true }
                : { audio: true };
            const stream = await navigator.mediaDevices.getUserMedia(constraints);
            streamRef.current = stream;

            setRecordingType(type);
            chunksRef.current = [];
            const preferredMime = type === 'video' ? 'video/webm' : 'audio/webm';
            const recorderOptions = typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(preferredMime)
                ? { mimeType: preferredMime }
                : undefined;
            const recorder = new MediaRecorder(stream, recorderOptions);

            recorder.ondataavailable = (e) => {
                if (e.data.size > 0) chunksRef.current.push(e.data);
            };

            recorder.onstop = () => {
                stream.getTracks().forEach(t => t.stop());
                if (streamRef.current === stream) streamRef.current = null;
                if (!isMountedRef.current) return;
                const blob = new Blob(chunksRef.current, {
                    type: preferredMime,
                });
                if (mediaUrlRef.current) URL.revokeObjectURL(mediaUrlRef.current);
                const nextUrl = URL.createObjectURL(blob);
                mediaUrlRef.current = nextUrl;
                setMediaBlob(blob);
                setMediaUrl(nextUrl);
            };

            mediaRecorderRef.current = recorder;
            recorder.start(100);
            setRecording(true);
            setPaused(false);
            setDuration(0);

            clearInterval(timerRef.current);
            timerRef.current = setInterval(() => {
                setDuration(prev => prev + 1);
            }, 1000);
        } catch (err) {
            setPermissionError('Camera/microphone access denied. Please allow permissions.');
            console.error(err);
        }
    };

    const stopRecording = () => {
        if (mediaRecorderRef.current && recording) {
            mediaRecorderRef.current.stop();
            setRecording(false);
            setPaused(false);
            clearInterval(timerRef.current);
        }
    };

    const togglePause = () => {
        if (!mediaRecorderRef.current) return;
        if (paused) {
            mediaRecorderRef.current.resume();
            clearInterval(timerRef.current);
            timerRef.current = setInterval(() => setDuration(prev => prev + 1), 1000);
        } else {
            mediaRecorderRef.current.pause();
            clearInterval(timerRef.current);
        }
        setPaused(!paused);
    };

    const resetRecording = () => {
        clearInterval(timerRef.current);
        if (mediaUrlRef.current) {
            URL.revokeObjectURL(mediaUrlRef.current);
            mediaUrlRef.current = null;
        }
        setMediaBlob(null);
        setMediaUrl(null);
        setDuration(0);
        setRecording(false);
        setPaused(false);
        setRecordingType(null);
    };

    const downloadRecording = () => {
        if (!mediaBlob || !mediaUrl) return;
        const ext = 'webm';
        const a = document.createElement('a');
        a.href = mediaUrl;
        a.download = `preploop-${recordingType}-${Date.now()}.${ext}`;
        a.click();
    };

    const formatTime = (s) => {
        const m = Math.floor(s / 60);
        const sec = s % 60;
        return `${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
    };

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
            clearInterval(timerRef.current);
            if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
                try {
                    mediaRecorderRef.current.stop();
                } catch { /* ignore */ }
            }
            if (streamRef.current) {
                streamRef.current.getTracks().forEach(t => t.stop());
                streamRef.current = null;
            }
            if (mediaUrlRef.current) {
                URL.revokeObjectURL(mediaUrlRef.current);
                mediaUrlRef.current = null;
            }
        };
    }, []);

    return (
        <div className="rec-panel">
            <div className="rec-header">
                <h3><Video size={16} /> Recording Studio</h3>
                {onClose && (
                    <button className="rec-close" onClick={onClose}><X size={16} /></button>
                )}
            </div>

            {permissionError && (
                <div className="rec-error">{permissionError}</div>
            )}

            {/* Idle — Choose type */}
            {!recording && !mediaUrl && (
                <div className="rec-type-select">
                    <button className="rec-type-btn" onClick={() => startRecording('video')}>
                        <Video size={20} />
                        <span>Record Video</span>
                    </button>
                    <button className="rec-type-btn" onClick={() => startRecording('audio')}>
                        <Mic size={20} />
                        <span>Record Audio</span>
                    </button>
                </div>
            )}

            {/* Recording active */}
            {recording && (
                <div className="rec-active">
                    <div className="rec-indicator">
                        <span className="rec-dot" />
                        <span>{paused ? 'Paused' : 'Recording'}</span>
                        <span className="rec-timer">{formatTime(duration)}</span>
                    </div>
                    <div className="rec-controls">
                        <button className="rec-ctrl-btn" onClick={togglePause}>
                            {paused ? <Play size={16} /> : <Pause size={16} />}
                        </button>
                        <button className="rec-ctrl-btn rec-stop" onClick={stopRecording}>
                            <Square size={16} />
                        </button>
                    </div>
                </div>
            )}

            {/* Playback */}
            {mediaUrl && !recording && (
                <div className="rec-playback">
                    {recordingType === 'video' ? (
                        <video ref={previewRef} src={mediaUrl} controls className="rec-video" />
                    ) : (
                        <audio src={mediaUrl} controls className="rec-audio" />
                    )}
                    <div className="rec-playback-info">
                        <span>Duration: {formatTime(duration)}</span>
                        <span>Type: {recordingType}</span>
                    </div>

                    {/* AI Analysis placeholder */}
                    <div className="rec-ai-badge">
                        <span>🤖 AI Speech Analysis</span>
                        <span className="rec-ai-coming">Coming Soon</span>
                    </div>

                    <div className="rec-playback-actions">
                        <button className="rec-action-btn" onClick={downloadRecording}>
                            <Download size={14} /> Download
                        </button>
                        <button className="rec-action-btn rec-reset" onClick={resetRecording}>
                            <RotateCcw size={14} /> Record Again
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
