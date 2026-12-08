import { useState, useEffect, useRef, useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import ToastContext from '../context/ToastContext';
import {Mic, Clock, SkipForward, CheckCircle} from 'lucide-react';
import RealtimeFeedback from './RealtimeFeedback';

import { authFetch } from '../utils/authFetch';

/**
 * Modern Interactive Interview Component
 * Features: Video/Audio support, Real-time feedback, Progress tracking
 */
export default function ModernInterviewContainer() {
  const navigate = useNavigate();
  const toastCtx = useContext(ToastContext);

  const notifyError = (title, message) => {
    if (toastCtx?.showToast) {
      toastCtx.showToast({
        type: 'error',
        title,
        description: message,
        duration: 5000,
      });
    } else if (typeof window !== 'undefined' && typeof window.toast === 'function') {
      window.toast({
        status: 'error',
        title,
        description: message,
        duration: 5000,
      });
    } else {
      console.error(`[Interview Error] ${title}: ${message}`);
    }
  };
  const FORM_LABELS = {
    answer: 'Your Answer',
  };

  const [interviewState, setInterviewState] = useState('intro'); // intro, recording, answered, completed
  const [currentQuestion, setCurrentQuestion] = useState(null);
  const [answers, setAnswers] = useState([]);
  const [currentAnswer, setCurrentAnswer] = useState('');
  const [realtimeFeedback, setRealtimeFeedback] = useState(null);
  const [isRecording, setIsRecording] = useState(false);
  const [score, setScore] = useState(0);
  const [timer, setTimer] = useState(0);
  const [selectedType, setSelectedType] = useState('technical');
  const [selectedDifficulty, setSelectedDifficulty] = useState('medium');
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);

  const INTERVIEW_TYPES = [
    { value: 'technical', label: '💻 Technical', icon: '💻' },
    { value: 'behavioral', label: '🤝 Behavioral', icon: '🤝' },
    { value: 'system-design', label: '🏗️ System Design', icon: '🏗️' },
    { value: 'coding', label: '🔧 Coding', icon: '🔧' }
  ];

  const DIFFICULTIES = [
    { value: 'easy', label: 'Easy', color: 'bg-green-100 text-green-800' },
    { value: 'medium', label: 'Medium', color: 'bg-yellow-100 text-yellow-800' },
    { value: 'hard', label: 'Hard', color: 'bg-red-100 text-red-800' }
  ];

  // Start interview
  const startInterview = async () => {
    try {
      const response = await authFetch('/api/ai/interview/v2/start', {
        method: 'POST',
        body: JSON.stringify({
          type: selectedType,
          difficulty: selectedDifficulty,
          duration: 30
        })
      });
      const data = await response.json();
      if (data.questions && data.questions.length > 0) {
        setCurrentQuestion(data.questions[0]);
        setInterviewState('recording');
        setTimer(0);
      }
    } catch (error) {
      console.error('Error starting interview:', error);
      notifyError('Failed to Start Interview', error?.message || 'Could not start the interview session.');
    }
  };

  // Timer effect
  useEffect(() => {
    let interval;
    if (interviewState === 'recording') {
      interval = setInterval(() => {
        setTimer(t => t + 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [interviewState]);

  // Record answer
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        audioChunksRef.current.push(event.data);
      };

      mediaRecorder.onstop = async () => {
        // Process recorded audio
        const _audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        // In real implementation, send to backend for transcription
        setCurrentAnswer('Audio recorded: ' + Math.round(timer) + 's');
      };

      mediaRecorder.start();
      setIsRecording(true);
    } catch (error) {
      console.error('Error accessing microphone:', error);
      notifyError('Microphone Access Required', 'Please allow microphone access in your browser to record your answer.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current.stream.getTracks().forEach(track => track.stop());
      setIsRecording(false);
    }
  };

  // Cleanup active recorder & media stream tracks on unmount
  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current) {
        if (mediaRecorderRef.current.state !== 'inactive') {
          try {
            mediaRecorderRef.current.stop();
          } catch { /* ignore */ }
        }
        mediaRecorderRef.current.stream?.getTracks().forEach(track => track.stop());
      }
    };
  }, []);

  // Get real-time feedback
  const getRealtimeFeedback = async () => {
    try {
      const response = await authFetch('/api/ai/interview/v2/feedback/realtime', {
        method: 'POST',
        body: JSON.stringify({
          question: currentQuestion?.question,
          answer: currentAnswer,
          type: selectedType,
          difficulty: selectedDifficulty
        })
      });
      if (!response.ok) throw new Error('Failed to retrieve real-time feedback.');
      const feedback = await response.json();
      setRealtimeFeedback(feedback);
      return feedback;
    } catch (error) {
      console.error('Error getting feedback:', error);
      notifyError('Feedback Notice', error?.message || 'Could not retrieve real-time feedback for this response.');
      return null;
    }
  };

  // Advance to next question or complete interview
  const advanceQuestion = async (nextAnswers) => {
    if (nextAnswers.length >= 5) {
      await completeInterview(nextAnswers);
      return;
    }

    try {
      const response = await authFetch('/api/ai/interview/v2/next-question', {
        method: 'POST',
        body: JSON.stringify({
          previousResponses: nextAnswers,
          type: selectedType,
          difficulty: selectedDifficulty
        })
      });
      if (!response.ok) throw new Error('Failed to load next question.');
      const data = await response.json();
      if (!data?.question) {
        await completeInterview(nextAnswers);
        return;
      }
      setCurrentQuestion(data.question);
      setCurrentAnswer('');
      setRealtimeFeedback(null);
      setTimer(0);
    } catch (error) {
      console.error('Error getting next question:', error);
      notifyError('Question Load Error', 'Could not load the next question. Concluding interview.');
      await completeInterview(nextAnswers);
    }
  };

  // Submit answer and move to next
  const submitAnswer = async () => {
    if (!currentAnswer.trim()) {
      notifyError('Answer Required', 'Please provide an answer before submitting.');
      return;
    }

    const feedback = await getRealtimeFeedback();
    const nextAnswers = [...answers, {
      question: currentQuestion,
      answer: currentAnswer,
      feedback
    }];
    setAnswers(nextAnswers);
    await advanceQuestion(nextAnswers);
  };

  // Skip current question (or finish when on final question)
  const skipQuestion = async () => {
    const trimmed = currentAnswer.trim();
    const nextAnswers = [...answers, {
      question: currentQuestion,
      answer: trimmed || '(Skipped)',
      feedback: null
    }];
    setAnswers(nextAnswers);
    await advanceQuestion(nextAnswers);
  };

  // Complete interview
  const completeInterview = async (finalAnswers = answers) => {
    try {
      const response = await authFetch('/api/ai/interview/v2/analysis/detailed', {
        method: 'POST',
        body: JSON.stringify({
          responses: finalAnswers.map(a => ({ question: a.question?.question || '', answer: a.answer })),
          type: selectedType,
          difficulty: selectedDifficulty,
          duration: timer
        })
      });
      if (!response.ok) throw new Error('Failed to complete interview analysis.');
      const analysis = await response.json();
      setScore(analysis.overall_score ?? 0);
      setInterviewState('completed');
    } catch (error) {
      console.error('Error completing interview:', error);
      notifyError('Completion Error', error?.message || 'Failed to complete interview analysis.');
    }
  };

  const resetInterview = () => {
    setInterviewState('intro');
    setCurrentQuestion(null);
    setAnswers([]);
    setCurrentAnswer('');
    setRealtimeFeedback(null);
    setScore(0);
    setTimer(0);
  };

  // === RENDER INTRO SCREEN ===
  if (interviewState === 'intro') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 p-6">
        <div className="max-w-4xl mx-auto">
          <div className="bg-white rounded-lg shadow-lg p-8">
            <h1 className="text-4xl font-bold text-center mb-2 text-gray-900">
              🎯 Modern AI Interview
            </h1>
            <p className="text-center text-gray-600 mb-8">
              Practice with real-time feedback and personalized insights
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-8">
              {/* Interview Type Selection */}
              <div>
                <h2 className="text-lg font-bold mb-4 text-gray-900">Interview Type</h2>
                <div className="space-y-3">
                  {INTERVIEW_TYPES.map(type => (
                    <button
                      key={type.value}
                      onClick={() => setSelectedType(type.value)}
                      className={`w-full p-4 rounded-lg border-2 transition-all ${
                        selectedType === type.value
                          ? 'border-indigo-500 bg-indigo-50'
                          : 'border-gray-200 hover:border-indigo-300'
                      }`}
                    >
                      <span className="text-lg mr-2">{type.icon}</span>
                      <span className="font-semibold">{type.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Difficulty Selection */}
              <div>
                <h2 className="text-lg font-bold mb-4 text-gray-900">Difficulty</h2>
                <div className="space-y-3">
                  {DIFFICULTIES.map(diff => (
                    <button
                      key={diff.value}
                      onClick={() => setSelectedDifficulty(diff.value)}
                      className={`w-full p-4 rounded-lg border-2 transition-all ${
                        selectedDifficulty === diff.value
                          ? `${diff.color} border-gray-400`
                          : 'border-gray-200 hover:border-gray-400'
                      }`}
                    >
                      <span className="font-semibold">{diff.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Feature Highlights */}
            <div className="bg-indigo-50 rounded-lg p-6 mb-8">
              <h3 className="font-bold text-gray-900 mb-4">✨ Features</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                <div className="flex items-center">
                  <span className="text-xl mr-2">⚡</span>
                  <span>Real-time Feedback</span>
                </div>
                <div className="flex items-center">
                  <span className="text-xl mr-2">📊</span>
                  <span>Analytics</span>
                </div>
                <div className="flex items-center">
                  <span className="text-xl mr-2">🎙️</span>
                  <span>Voice Recording</span>
                </div>
                <div className="flex items-center">
                  <span className="text-xl mr-2">📈</span>
                  <span>Progress Tracking</span>
                </div>
              </div>
            </div>

            <button
              onClick={startInterview}
              className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-4 rounded-lg text-lg transition-all transform hover:scale-105"
            >
              ▶️ Start Interview
            </button>
          </div>
        </div>
      </div>
    );
  }

  // === RENDER RECORDING SCREEN ===
  if (interviewState === 'recording') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 p-6">
        <div className="max-w-4xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Main Question Area */}
            <div className="lg:col-span-2">
              <div className="bg-white rounded-lg shadow-lg p-8 mb-6">
                {/* Progress Bar */}
                <div className="mb-6">
                  <div className="flex justify-between text-sm font-semibold mb-2">
                    <span>Question {answers.length + 1}</span>
                    <span><Clock size={16} className="inline mr-1" />{Math.floor(timer / 60)}:{timer % 60 < 10 ? '0' : ''}{timer % 60}</span>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-2">
                    <div
                      className="bg-indigo-600 h-2 rounded-full transition-all"
                      style={{ width: `${((answers.length + 1) / 5) * 100}%` }}
                    />
                  </div>
                </div>

                {/* Question Display */}
                <h2 className="text-2xl font-bold text-gray-900 mb-6">
                  {currentQuestion?.question}
                </h2>

                {currentQuestion?.context && (
                  <div className="bg-blue-50 border-l-4 border-blue-500 p-4 mb-6">
                    <p className="text-gray-700">
                      <span className="font-semibold">💡 Tip:</span> {currentQuestion.context}
                    </p>
                  </div>
                )}

                {/* Text Input Area */}
                <div className="mb-6">
                    <label className="block font-semibold text-gray-900 mb-2">{FORM_LABELS.answer}</label>
                  <textarea
                    value={currentAnswer}
                    onChange={(e) => setCurrentAnswer(e.target.value)}
                    placeholder="Type your answer here or use the microphone button..."
                    className="w-full p-4 border-2 border-gray-300 rounded-lg focus:border-indigo-500 focus:outline-none resize-none"
                    rows="6"
                  />
                </div>

                {/* Audio Recording Controls */}
                <div className="flex gap-4 mb-6">
                  {isRecording ? (
                    <button
                      onClick={stopRecording}
                      className="flex-1 bg-red-500 hover:bg-red-600 text-white font-bold py-3 rounded-lg flex items-center justify-center gap-2 transition-all"
                    >
                      <span className="animate-pulse">●</span> Stop Recording
                    </button>
                  ) : (
                    <button
                      onClick={startRecording}
                      className="flex-1 bg-green-500 hover:bg-green-600 text-white font-bold py-3 rounded-lg flex items-center justify-center gap-2 transition-all"
                    >
                      <Mic size={20} /> Record Answer
                    </button>
                  )}
                </div>

                {/* Action Buttons */}
                <div className="flex gap-4">
                  <button
                    onClick={submitAnswer}
                    className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 rounded-lg flex items-center justify-center gap-2 transition-all"
                  >
                    <CheckCircle size={20} /> Submit Answer
                  </button>
                  <button
                    onClick={skipQuestion}
                    className="flex-1 bg-gray-500 hover:bg-gray-600 text-white font-bold py-3 rounded-lg flex items-center justify-center gap-2 transition-all"
                  >
                    <SkipForward size={20} /> {answers.length >= 4 ? 'Finish' : 'Skip'}
                  </button>
                </div>
              </div>
            </div>

            {/* Sidebar - Real-time Feedback */}
            <div>
              <RealtimeFeedback feedback={realtimeFeedback} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // === RENDER COMPLETION SCREEN ===
  if (interviewState === 'completed') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 p-6">
        <div className="max-w-2xl mx-auto">
          <div className="bg-white rounded-lg shadow-lg p-8 text-center">
            <div className="mb-6">
              <div className="text-7xl font-bold text-indigo-600 mb-4">{score}</div>
              <h1 className="text-3xl font-bold text-gray-900 mb-2">Interview Complete!</h1>
              <p className="text-gray-600">Great effort! Check your detailed analysis below.</p>
            </div>

            <div className="bg-gradient-to-r from-indigo-50 to-blue-50 rounded-lg p-6 mb-8">
              <div className="grid grid-cols-2 gap-4 mb-6">
                <div className="bg-white rounded-lg p-4">
                  <div className="text-2xl font-bold text-indigo-600">{answers.length}</div>
                  <div className="text-sm text-gray-600">Questions Answered</div>
                </div>
                <div className="bg-white rounded-lg p-4">
                  <div className="text-2xl font-bold text-green-600">{Math.floor(timer / 60)}m</div>
                  <div className="text-sm text-gray-600">Total Time</div>
                </div>
              </div>
            </div>

            <div className="space-y-3 mb-8">
              <button
                onClick={() => navigate('/interview-analytics')}
                className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 rounded-lg transition-all"
              >
                📊 View Detailed Analysis
              </button>
              <button
                onClick={() => navigate('/learning-path')}
                className="w-full bg-blue-500 hover:bg-blue-600 text-white font-bold py-3 rounded-lg transition-all"
              >
                📈 View Learning Path
              </button>
              <button
                onClick={resetInterview}
                className="w-full bg-gray-500 hover:bg-gray-600 text-white font-bold py-3 rounded-lg transition-all"
              >
                🔄 Try Another Interview
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
