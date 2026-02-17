'use client'

import { useState, useRef, useEffect, useCallback } from 'react'
import { callAIAgent, extractText } from '@/lib/aiAgent'
import { uploadAndTrainDocument, getDocuments, deleteDocuments, crawlWebsite, validateFile } from '@/lib/ragKnowledgeBase'
import type { RAGDocument } from '@/lib/ragKnowledgeBase'
import { useLyzrAgentEvents } from '@/lib/lyzrAgentEvents'
import { AgentActivityPanel } from '@/components/AgentActivityPanel'
import { cn } from '@/lib/utils'
import { FiMessageSquare, FiPhone, FiClock, FiHome, FiSearch, FiSend, FiMic, FiMicOff, FiPhoneOff, FiUpload, FiTrash2, FiGlobe, FiFile, FiX, FiChevronRight, FiActivity, FiZap, FiLoader, FiPhoneCall, FiArrowLeft, FiDatabase, FiChevronDown, FiChevronUp } from 'react-icons/fi'

// ---- Constants ----
const CHAT_AGENT_ID = '6993c232daf10133fd24fc5b'
const VOICE_AGENT_ID = '6993c23328f956cd38c67053'
const RAG_ID = '6993c21e869797813b09b8f8'

// ---- Types ----
interface ChatMessage {
  id: string
  role: 'user' | 'agent'
  text: string
  confidence?: string
  category?: string
  timestamp: string
}

interface Interaction {
  id: string
  channel: 'chat' | 'voice'
  startTime: string
  endTime: string
  messages: ChatMessage[]
  preview: string
}

// ---- Markdown helpers ----
function formatInline(text: string) {
  const parts = text.split(/\*\*(.*?)\*\*/g)
  if (parts.length === 1) return text
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <strong key={i} className="font-semibold">
        {part}
      </strong>
    ) : (
      part
    )
  )
}

function renderMarkdown(text: string) {
  if (!text) return null
  return (
    <div className="space-y-1.5">
      {text.split('\n').map((line, i) => {
        if (line.startsWith('### '))
          return (
            <h4 key={i} className="font-semibold text-sm mt-3 mb-1">
              {line.slice(4)}
            </h4>
          )
        if (line.startsWith('## '))
          return (
            <h3 key={i} className="font-semibold text-base mt-3 mb-1">
              {line.slice(3)}
            </h3>
          )
        if (line.startsWith('# '))
          return (
            <h2 key={i} className="font-bold text-lg mt-4 mb-2">
              {line.slice(2)}
            </h2>
          )
        if (line.startsWith('- ') || line.startsWith('* '))
          return (
            <li key={i} className="ml-4 list-disc text-sm">
              {formatInline(line.slice(2))}
            </li>
          )
        if (/^\d+\.\s/.test(line))
          return (
            <li key={i} className="ml-4 list-decimal text-sm">
              {formatInline(line.replace(/^\d+\.\s/, ''))}
            </li>
          )
        if (!line.trim()) return <div key={i} className="h-1" />
        return (
          <p key={i} className="text-sm leading-relaxed">
            {formatInline(line)}
          </p>
        )
      })}
    </div>
  )
}

// ---- Waveform Bars ----
function WaveformVisualizer({ active }: { active: boolean }) {
  const [heights, setHeights] = useState<number[]>([12, 18, 14, 22, 10, 28, 20, 16, 24, 14, 18, 12])

  useEffect(() => {
    if (!active) return
    const interval = setInterval(() => {
      setHeights((prev) =>
        prev.map(() => 8 + Math.floor(Math.random() * 48))
      )
    }, 200)
    return () => clearInterval(interval)
  }, [active])

  return (
    <div className="flex items-center justify-center gap-[3px] h-16">
      {heights.map((h, i) => (
        <div
          key={i}
          className={cn('w-[3px] rounded-full transition-all duration-200', active ? 'bg-[hsl(36,60%,31%)]' : 'bg-muted-foreground/30')}
          style={{ height: active ? `${h}px` : `${10 + Math.abs(i - 6) * 2}px` }}
        />
      ))}
    </div>
  )
}

// ---- Confidence Badge ----
function ConfidenceBadge({ level }: { level: string }) {
  const colors: Record<string, string> = {
    high: 'bg-green-900/40 text-green-300 border-green-700/40',
    medium: 'bg-yellow-900/40 text-yellow-300 border-yellow-700/40',
    low: 'bg-red-900/40 text-red-300 border-red-700/40',
  }
  return (
    <span className={cn('text-[10px] px-2 py-0.5 rounded-full border font-medium uppercase tracking-wider', colors[level] || 'bg-muted text-muted-foreground border-border')}>
      {level}
    </span>
  )
}

// ---- Category Badge ----
function CategoryBadge({ category }: { category: string }) {
  return (
    <span className="text-[10px] px-2 py-0.5 rounded-full border border-border bg-secondary text-muted-foreground font-medium uppercase tracking-wider">
      {category}
    </span>
  )
}

// ---- Metric Card ----
function MetricCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: string | number }) {
  return (
    <div className="bg-card border border-border rounded-lg p-5 shadow-lg">
      <div className="flex items-center gap-3 mb-2">
        <div className="text-[hsl(36,60%,31%)]">{icon}</div>
        <span className="text-xs text-muted-foreground uppercase tracking-wider font-medium">{label}</span>
      </div>
      <div className="text-2xl font-semibold text-foreground">{value}</div>
    </div>
  )
}

// ---- Skeleton Loader ----
function SkeletonLine({ width }: { width: string }) {
  return <div className={cn('h-3 rounded bg-muted animate-pulse', width)} />
}

// ---- Main Page ----
export default function Page() {
  // ---- Navigation ----
  const [screen, setScreen] = useState<'dashboard' | 'chat' | 'voice' | 'history'>('dashboard')
  const [sampleData, setSampleData] = useState(false)

  // ---- Chat ----
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const [chatInput, setChatInput] = useState('')
  const [chatLoading, setChatLoading] = useState(false)
  const [chatError, setChatError] = useState<string | null>(null)
  const [chatSessionId, setChatSessionId] = useState<string>('')
  const chatEndRef = useRef<HTMLDivElement>(null)

  // ---- Voice ----
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle')
  const [voiceTranscript, setVoiceTranscript] = useState<Array<{ role: string; text: string }>>([])
  const [isMuted, setIsMuted] = useState(false)
  const isMutedRef = useRef(false)
  const wsRef = useRef<WebSocket | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const micContextRef = useRef<AudioContext | null>(null)
  const processorRef = useRef<ScriptProcessorNode | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const nextPlayTimeRef = useRef(0)
  const sampleRateRef = useRef(24000)

  // ---- Interaction History ----
  const [interactions, setInteractions] = useState<Interaction[]>([])
  const [historySearch, setHistorySearch] = useState('')
  const [historyFilter, setHistoryFilter] = useState<'all' | 'chat' | 'voice'>('all')
  const [expandedInteraction, setExpandedInteraction] = useState<string | null>(null)

  // ---- KB ----
  const [kbDocuments, setKbDocuments] = useState<RAGDocument[]>([])
  const [kbLoading, setKbLoading] = useState(false)
  const [kbError, setKbError] = useState<string | null>(null)
  const [kbSuccess, setKbSuccess] = useState<string | null>(null)
  const [crawlUrl, setCrawlUrl] = useState('')
  const [crawlLoading, setCrawlLoading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // ---- Metrics ----
  const [totalChats, setTotalChats] = useState(0)
  const [totalCalls, setTotalCalls] = useState(0)

  // ---- Agent Activity ----
  const [agentSessionId, setAgentSessionId] = useState<string | null>(null)
  const [showActivityPanel, setShowActivityPanel] = useState(false)
  const agentActivity = useLyzrAgentEvents(agentSessionId)

  // ---- Sync muted ref ----
  useEffect(() => {
    isMutedRef.current = isMuted
  }, [isMuted])

  // ---- Scroll chat ----
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chatMessages])

  // ---- Load KB on mount ----
  useEffect(() => {
    loadKBDocuments()
  }, [])

  // ---- Sample data ----
  useEffect(() => {
    if (sampleData && interactions.length === 0) {
      const now = Date.now()
      const sampleInteractions: Interaction[] = [
        {
          id: 'sample-1',
          channel: 'chat',
          startTime: new Date(now - 3600000).toISOString(),
          endTime: new Date(now - 3500000).toISOString(),
          messages: [
            { id: 's1', role: 'user', text: 'How do I reset my password?', timestamp: new Date(now - 3600000).toISOString() },
            { id: 's2', role: 'agent', text: 'To reset your password, go to the login page and click "Forgot Password". You will receive an email with a reset link. Follow the instructions in the email to create a new password.', confidence: 'high', category: 'technical', timestamp: new Date(now - 3590000).toISOString() },
          ],
          preview: 'How do I reset my password?',
        },
        {
          id: 'sample-2',
          channel: 'voice',
          startTime: new Date(now - 7200000).toISOString(),
          endTime: new Date(now - 7000000).toISOString(),
          messages: [
            { id: 's3', role: 'user', text: 'What are your business hours?', timestamp: new Date(now - 7200000).toISOString() },
            { id: 's4', role: 'agent', text: 'Our business hours are Monday through Friday, 9 AM to 6 PM Eastern Time. We also offer limited support on Saturdays from 10 AM to 2 PM.', confidence: 'high', category: 'general', timestamp: new Date(now - 7190000).toISOString() },
          ],
          preview: 'What are your business hours?',
        },
        {
          id: 'sample-3',
          channel: 'chat',
          startTime: new Date(now - 86400000).toISOString(),
          endTime: new Date(now - 86300000).toISOString(),
          messages: [
            { id: 's5', role: 'user', text: 'I need help with my billing statement', timestamp: new Date(now - 86400000).toISOString() },
            { id: 's6', role: 'agent', text: 'I would be happy to help you with your billing statement. Could you please provide your account number or the email associated with your account so I can look up your records?', confidence: 'medium', category: 'billing', timestamp: new Date(now - 86390000).toISOString() },
          ],
          preview: 'I need help with my billing statement',
        },
        {
          id: 'sample-4',
          channel: 'voice',
          startTime: new Date(now - 172800000).toISOString(),
          endTime: new Date(now - 172600000).toISOString(),
          messages: [
            { id: 's7', role: 'user', text: 'Can I upgrade my subscription plan?', timestamp: new Date(now - 172800000).toISOString() },
            { id: 's8', role: 'agent', text: 'Absolutely! You can upgrade your subscription plan from your account settings. Navigate to Settings > Subscription > Upgrade Plan. You will see all available plans with their features and pricing.', confidence: 'high', category: 'product', timestamp: new Date(now - 172790000).toISOString() },
          ],
          preview: 'Can I upgrade my subscription plan?',
        },
      ]
      setInteractions(sampleInteractions)
      setTotalChats(12)
      setTotalCalls(5)
    }
  }, [sampleData, interactions.length])

  // ---- KB Functions ----
  const loadKBDocuments = async () => {
    setKbLoading(true)
    setKbError(null)
    const result = await getDocuments(RAG_ID)
    if (result.success) {
      setKbDocuments(Array.isArray(result.documents) ? result.documents : [])
    } else {
      setKbError(result.error || 'Failed to load documents')
    }
    setKbLoading(false)
  }

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const validation = validateFile(file)
    if (!validation.valid) {
      setKbError(validation.error || 'Invalid file type')
      return
    }
    setKbLoading(true)
    setKbError(null)
    setKbSuccess(null)
    const result = await uploadAndTrainDocument(RAG_ID, file)
    if (result.success) {
      setKbSuccess(`"${file.name}" uploaded and training started`)
      await loadKBDocuments()
    } else {
      setKbError(result.error || 'Upload failed')
    }
    setKbLoading(false)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleDeleteDoc = async (fileName: string) => {
    setKbLoading(true)
    setKbError(null)
    const result = await deleteDocuments(RAG_ID, [fileName])
    if (result.success) {
      setKbDocuments((prev) => prev.filter((d) => d.fileName !== fileName))
      setKbSuccess(`"${fileName}" deleted`)
    } else {
      setKbError(result.error || 'Delete failed')
    }
    setKbLoading(false)
  }

  const handleCrawl = async () => {
    if (!crawlUrl.trim()) return
    setCrawlLoading(true)
    setKbError(null)
    setKbSuccess(null)
    const result = await crawlWebsite(RAG_ID, crawlUrl.trim())
    if (result.success) {
      setKbSuccess(`Website crawled successfully: ${crawlUrl}`)
      setCrawlUrl('')
      await loadKBDocuments()
    } else {
      setKbError(result.error || 'Crawl failed')
    }
    setCrawlLoading(false)
  }

  // ---- Chat Functions ----
  const startNewChat = () => {
    const sessionId = `chat_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
    setChatSessionId(sessionId)
    setChatMessages([])
    setChatError(null)
    setAgentSessionId(sessionId)
    setScreen('chat')
  }

  const sendChatMessage = async () => {
    const message = chatInput.trim()
    if (!message || chatLoading) return

    const userMsg: ChatMessage = {
      id: `msg_${Date.now()}`,
      role: 'user',
      text: message,
      timestamp: new Date().toISOString(),
    }
    setChatMessages((prev) => [...prev, userMsg])
    setChatInput('')
    setChatLoading(true)
    setChatError(null)
    agentActivity.setProcessing(true)

    try {
      const result = await callAIAgent(message, CHAT_AGENT_ID, { session_id: chatSessionId })
      agentActivity.setProcessing(false)

      if (result.success) {
        const responseText = result?.response?.result?.response || extractText(result.response) || result?.response?.message || 'No response received.'
        const confidence = result?.response?.result?.confidence || ''
        const category = result?.response?.result?.category || ''

        if (result.session_id && result.session_id !== chatSessionId) {
          setAgentSessionId(result.session_id)
        }

        const agentMsg: ChatMessage = {
          id: `msg_${Date.now()}_agent`,
          role: 'agent',
          text: responseText,
          confidence,
          category,
          timestamp: new Date().toISOString(),
        }
        setChatMessages((prev) => [...prev, agentMsg])
      } else {
        setChatError(result.error || 'Failed to get response. Please try again.')
      }
    } catch {
      agentActivity.setProcessing(false)
      setChatError('An unexpected error occurred. Please try again.')
    }
    setChatLoading(false)
  }

  const endChat = () => {
    if (chatMessages.length > 0) {
      const interaction: Interaction = {
        id: `int_${Date.now()}`,
        channel: 'chat',
        startTime: chatMessages[0]?.timestamp || new Date().toISOString(),
        endTime: new Date().toISOString(),
        messages: chatMessages,
        preview: chatMessages[0]?.text || 'Chat session',
      }
      setInteractions((prev) => [interaction, ...prev])
      setTotalChats((prev) => prev + 1)
    }
    setChatMessages([])
    setChatSessionId('')
    setChatError(null)
    setAgentSessionId(null)
    setScreen('dashboard')
  }

  // ---- Voice Functions ----
  const cleanupVoice = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    processorRef.current?.disconnect()
    audioContextRef.current?.close().catch(() => {})
    micContextRef.current?.close().catch(() => {})
    streamRef.current = null
    processorRef.current = null
    audioContextRef.current = null
    micContextRef.current = null
  }, [])

  const startVoiceCall = async () => {
    try {
      setVoiceStatus('connecting')
      setVoiceTranscript([])
      setScreen('voice')

      const res = await fetch('https://voice-sip.studio.lyzr.ai/session/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId: VOICE_AGENT_ID }),
      })
      const data = await res.json()
      if (!data.wsUrl) throw new Error('No WebSocket URL received')

      sampleRateRef.current = data.audioConfig?.sampleRate || 24000

      const audioCtx = new AudioContext({ sampleRate: sampleRateRef.current })
      audioContextRef.current = audioCtx
      nextPlayTimeRef.current = 0

      const ws = new WebSocket(data.wsUrl)
      wsRef.current = ws

      ws.onopen = async () => {
        setVoiceStatus('connected')

        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              sampleRate: sampleRateRef.current,
              channelCount: 1,
              echoCancellation: true,
              noiseSuppression: true,
            },
          })
          streamRef.current = stream

          const micCtx = new AudioContext({ sampleRate: sampleRateRef.current })
          micContextRef.current = micCtx
          const source = micCtx.createMediaStreamSource(stream)
          const processor = micCtx.createScriptProcessor(4096, 1, 1)
          processorRef.current = processor

          const silentGain = micCtx.createGain()
          silentGain.gain.value = 0
          silentGain.connect(micCtx.destination)

          source.connect(processor)
          processor.connect(silentGain)

          processor.onaudioprocess = (e) => {
            if (ws.readyState === WebSocket.OPEN && !isMutedRef.current) {
              const float32 = e.inputBuffer.getChannelData(0)
              const int16 = new Int16Array(float32.length)
              for (let i = 0; i < float32.length; i++) {
                const s = Math.max(-1, Math.min(1, float32[i]))
                int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff
              }
              const base64 = btoa(String.fromCharCode(...new Uint8Array(int16.buffer)))
              ws.send(JSON.stringify({ type: 'audio', audio: base64, sampleRate: sampleRateRef.current }))
            }
          }
        } catch {
          setVoiceStatus('error')
        }
      }

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data)

          if (msg.type === 'audio' && msg.audio) {
            const binaryStr = atob(msg.audio)
            const bytes = new Uint8Array(binaryStr.length)
            for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i)

            const int16 = new Int16Array(bytes.buffer)
            const float32 = new Float32Array(int16.length)
            for (let i = 0; i < int16.length; i++) float32[i] = int16[i] / 0x7fff

            const ctx = audioContextRef.current
            if (ctx) {
              const buffer = ctx.createBuffer(1, float32.length, sampleRateRef.current)
              buffer.getChannelData(0).set(float32)
              const srcNode = ctx.createBufferSource()
              srcNode.buffer = buffer
              srcNode.connect(ctx.destination)

              const now = ctx.currentTime
              const startTime = Math.max(now, nextPlayTimeRef.current)
              srcNode.start(startTime)
              nextPlayTimeRef.current = startTime + buffer.duration
            }
          } else if (msg.type === 'transcript') {
            setVoiceTranscript((prev) => [...prev, { role: msg.role || 'agent', text: msg.text || msg.transcript || '' }])
          } else if (msg.type === 'clear') {
            nextPlayTimeRef.current = 0
          } else if (msg.type === 'error') {
            console.error('Voice error:', msg.message)
          }
        } catch {
          // Not JSON
        }
      }

      ws.onerror = () => setVoiceStatus('error')
      ws.onclose = () => {
        setVoiceStatus('idle')
        cleanupVoice()
      }
    } catch {
      setVoiceStatus('error')
    }
  }

  const endVoiceCall = () => {
    wsRef.current?.close()
    cleanupVoice()
    setVoiceStatus('idle')

    if (voiceTranscript.length > 0) {
      const msgs: ChatMessage[] = voiceTranscript.map((t, i) => ({
        id: `vmsg_${Date.now()}_${i}`,
        role: (t.role === 'user' ? 'user' : 'agent') as 'user' | 'agent',
        text: t.text,
        timestamp: new Date().toISOString(),
      }))
      const interaction: Interaction = {
        id: `int_voice_${Date.now()}`,
        channel: 'voice',
        startTime: new Date(Date.now() - 60000).toISOString(),
        endTime: new Date().toISOString(),
        messages: msgs,
        preview: voiceTranscript[0]?.text || 'Voice call',
      }
      setInteractions((prev) => [interaction, ...prev])
      setTotalCalls((prev) => prev + 1)
    }
    setVoiceTranscript([])
    setScreen('dashboard')
  }

  const toggleMute = () => setIsMuted((prev) => !prev)

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      wsRef.current?.close()
      cleanupVoice()
    }
  }, [cleanupVoice])

  // ---- Helpers ----
  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    } catch {
      return ''
    }
  }

  const formatDuration = (start: string, end: string) => {
    try {
      const diff = new Date(end).getTime() - new Date(start).getTime()
      const mins = Math.floor(diff / 60000)
      const secs = Math.floor((diff % 60000) / 1000)
      if (mins > 0) return `${mins}m ${secs}s`
      return `${secs}s`
    } catch {
      return '--'
    }
  }

  // ---- Filter interactions ----
  const filteredInteractions = interactions.filter((i) => {
    if (historyFilter !== 'all' && i.channel !== historyFilter) return false
    if (historySearch.trim()) {
      const searchLower = historySearch.toLowerCase()
      return Array.isArray(i.messages) && i.messages.some((m) => m.text.toLowerCase().includes(searchLower))
    }
    return true
  })

  // ---- Nav Items ----
  const navItems = [
    { id: 'dashboard' as const, label: 'Dashboard', icon: <FiHome size={18} /> },
    { id: 'chat' as const, label: 'Chat', icon: <FiMessageSquare size={18} /> },
    { id: 'voice' as const, label: 'Start Call', icon: <FiPhone size={18} /> },
    { id: 'history' as const, label: 'History', icon: <FiClock size={18} /> },
  ]

  return (
    <div className="flex h-screen bg-background text-foreground overflow-hidden">
      {/* ---- Sidebar ---- */}
      <aside className="w-64 flex-shrink-0 bg-[hsl(20,28%,6%)] border-r border-[hsl(20,18%,12%)] flex flex-col">
        <div className="px-6 py-6 border-b border-[hsl(20,18%,12%)]">
          <h1 className="text-xl font-semibold tracking-wide text-foreground">OmniServe</h1>
          <p className="text-xs text-muted-foreground mt-1 tracking-wider uppercase">Customer Service</p>
        </div>

        <nav className="flex-1 py-4 px-3 space-y-1">
          {navItems.map((item) => {
            const isActive = screen === item.id || (item.id === 'voice' && screen === 'voice')
            return (
              <button
                key={item.id}
                onClick={() => {
                  if (item.id === 'chat') {
                    if (chatMessages.length === 0) startNewChat()
                    else setScreen('chat')
                  } else if (item.id === 'voice') {
                    if (voiceStatus === 'idle') startVoiceCall()
                    else setScreen('voice')
                  } else {
                    setScreen(item.id)
                  }
                }}
                className={cn('w-full flex items-center gap-3 px-4 py-3 rounded-lg text-sm font-medium transition-all duration-200', isActive ? 'bg-[hsl(36,60%,31%)] text-[hsl(35,20%,95%)]' : 'text-muted-foreground hover:bg-secondary hover:text-foreground')}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            )
          })}
        </nav>

        <div className="px-4 py-4 border-t border-[hsl(20,18%,12%)]">
          <p className="text-[10px] text-muted-foreground uppercase tracking-widest mb-3 font-medium">Agents</p>
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <div className={cn('w-2 h-2 rounded-full', chatLoading ? 'bg-[hsl(36,60%,31%)] animate-pulse' : 'bg-green-600')} />
              <span className="text-xs text-muted-foreground">Chat Support</span>
            </div>
            <div className="flex items-center gap-2">
              <div className={cn('w-2 h-2 rounded-full', voiceStatus === 'connected' ? 'bg-[hsl(36,60%,31%)] animate-pulse' : voiceStatus === 'connecting' ? 'bg-yellow-500 animate-pulse' : 'bg-green-600')} />
              <span className="text-xs text-muted-foreground">Voice Support</span>
            </div>
          </div>

          <button
            onClick={() => setShowActivityPanel((prev) => !prev)}
            className="mt-3 w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-muted-foreground hover:bg-secondary transition-colors"
          >
            <FiActivity size={14} />
            <span>Agent Activity</span>
            {agentActivity.isProcessing && <div className="w-1.5 h-1.5 rounded-full bg-[hsl(36,60%,31%)] animate-pulse ml-auto" />}
          </button>
        </div>
      </aside>

      {/* ---- Main ---- */}
      <main className="flex-1 flex flex-col overflow-hidden">
        {/* Top Bar */}
        <header className="h-14 flex items-center justify-between px-6 border-b border-border bg-card flex-shrink-0">
          <div className="flex items-center gap-3">
            {(screen === 'chat' || screen === 'voice') && (
              <button onClick={() => setScreen('dashboard')} className="text-muted-foreground hover:text-foreground transition-colors">
                <FiArrowLeft size={18} />
              </button>
            )}
            <h2 className="text-sm font-semibold tracking-wide">
              {screen === 'dashboard' && 'Dashboard'}
              {screen === 'chat' && 'Chat Support'}
              {screen === 'voice' && 'Voice Support'}
              {screen === 'history' && 'Interaction History'}
            </h2>
          </div>

          <label className="flex items-center gap-2 cursor-pointer select-none">
            <span className="text-xs text-muted-foreground">Sample Data</span>
            <div className="relative">
              <input type="checkbox" checked={sampleData} onChange={(e) => setSampleData(e.target.checked)} className="sr-only" />
              <div className={cn('w-9 h-5 rounded-full transition-colors', sampleData ? 'bg-[hsl(36,60%,31%)]' : 'bg-muted')} />
              <div className={cn('absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow-sm', sampleData ? 'translate-x-4' : 'translate-x-0')} />
            </div>
          </label>
        </header>

        <div className="flex-1 flex overflow-hidden">
          <div className="flex-1 overflow-y-auto">
            {/* ======== DASHBOARD ======== */}
            {screen === 'dashboard' && (
              <div className="p-6 space-y-6 max-w-6xl mx-auto">
                {/* Channel Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="bg-card border border-border rounded-lg p-6 shadow-lg hover:shadow-xl transition-shadow">
                    <div className="flex items-center gap-4 mb-4">
                      <div className="w-12 h-12 rounded-lg bg-[hsl(36,60%,31%)]/15 flex items-center justify-center">
                        <FiMessageSquare size={24} className="text-[hsl(36,60%,31%)]" />
                      </div>
                      <div>
                        <h3 className="text-lg font-semibold text-foreground">Chat Support</h3>
                        <p className="text-xs text-muted-foreground">Text-based customer assistance</p>
                      </div>
                    </div>
                    <p className="text-sm text-muted-foreground mb-5 leading-relaxed">
                      Start a live chat session with our AI-powered support agent. Get instant answers to your questions about billing, technical issues, and more.
                    </p>
                    <button
                      onClick={startNewChat}
                      className="w-full py-2.5 px-4 rounded-lg bg-[hsl(36,60%,31%)] text-[hsl(35,20%,95%)] text-sm font-medium hover:brightness-110 transition-all flex items-center justify-center gap-2"
                    >
                      <FiMessageSquare size={16} />
                      Start Chat
                    </button>
                  </div>

                  <div className="bg-card border border-border rounded-lg p-6 shadow-lg hover:shadow-xl transition-shadow">
                    <div className="flex items-center gap-4 mb-4">
                      <div className="w-12 h-12 rounded-lg bg-[hsl(36,60%,31%)]/15 flex items-center justify-center">
                        <FiPhone size={24} className="text-[hsl(36,60%,31%)]" />
                      </div>
                      <div>
                        <h3 className="text-lg font-semibold text-foreground">Voice Support</h3>
                        <p className="text-xs text-muted-foreground">Speak with our AI agent</p>
                      </div>
                    </div>
                    <p className="text-sm text-muted-foreground mb-5 leading-relaxed">
                      Have a voice conversation with our AI support agent. Perfect for complex questions or when you prefer speaking over typing.
                    </p>
                    <button
                      onClick={startVoiceCall}
                      disabled={voiceStatus !== 'idle'}
                      className="w-full py-2.5 px-4 rounded-lg bg-[hsl(36,60%,31%)] text-[hsl(35,20%,95%)] text-sm font-medium hover:brightness-110 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <FiPhoneCall size={16} />
                      Start Call
                    </button>
                  </div>
                </div>

                {/* Metrics */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <MetricCard icon={<FiMessageSquare size={18} />} label="Total Chats" value={totalChats} />
                  <MetricCard icon={<FiPhone size={18} />} label="Total Calls" value={totalCalls} />
                  <MetricCard icon={<FiZap size={18} />} label="Avg Response" value={sampleData ? '1.2s' : '--'} />
                  <MetricCard icon={<FiActivity size={18} />} label="Active Sessions" value={chatSessionId ? 1 : voiceStatus === 'connected' ? 1 : 0} />
                </div>

                {/* Recent Interactions */}
                <div className="bg-card border border-border rounded-lg shadow-lg">
                  <div className="px-5 py-4 border-b border-border">
                    <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">Recent Interactions</h3>
                  </div>
                  <div className="divide-y divide-border">
                    {interactions.length === 0 ? (
                      <div className="p-8 text-center">
                        <FiMessageSquare size={32} className="mx-auto text-muted-foreground/30 mb-3" />
                        <p className="text-sm text-muted-foreground">No interactions yet -- start your first chat or call!</p>
                        <div className="flex justify-center gap-2 mt-4 items-center">
                          <FiChevronRight size={16} className="text-muted-foreground/30" />
                          <span className="text-xs text-muted-foreground">Use the channel cards above</span>
                        </div>
                      </div>
                    ) : (
                      interactions.slice(0, 5).map((interaction) => (
                        <div key={interaction.id} className="px-5 py-3 flex items-center gap-4 hover:bg-secondary/50 transition-colors cursor-pointer" onClick={() => { setScreen('history'); setExpandedInteraction(interaction.id) }}>
                          <div className="w-8 h-8 rounded-lg bg-secondary flex items-center justify-center flex-shrink-0">
                            {interaction.channel === 'chat' ? <FiMessageSquare size={14} className="text-muted-foreground" /> : <FiPhone size={14} className="text-muted-foreground" />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm text-foreground truncate">{interaction.preview}</p>
                            <p className="text-xs text-muted-foreground">{formatTime(interaction.startTime)}</p>
                          </div>
                          <span className="text-[10px] px-2 py-0.5 rounded-full border border-border bg-secondary text-muted-foreground uppercase tracking-wider flex-shrink-0">
                            {interaction.channel}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Knowledge Base */}
                <div className="bg-card border border-border rounded-lg shadow-lg">
                  <div className="px-5 py-4 border-b border-border flex items-center gap-3">
                    <FiDatabase size={16} className="text-[hsl(36,60%,31%)]" />
                    <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">Knowledge Base</h3>
                  </div>
                  <div className="p-5 space-y-5">
                    {/* Upload */}
                    <div>
                      <p className="text-xs text-muted-foreground mb-3">Upload documents (PDF, DOCX, TXT) to train the knowledge base.</p>
                      <input ref={fileInputRef} type="file" accept=".pdf,.docx,.txt" onChange={handleFileUpload} className="hidden" />
                      <button
                        onClick={() => fileInputRef.current?.click()}
                        disabled={kbLoading}
                        className="flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-secondary text-sm text-foreground hover:bg-muted transition-colors disabled:opacity-50"
                      >
                        <FiUpload size={14} />
                        Upload Document
                      </button>
                    </div>

                    {/* Crawl */}
                    <div>
                      <p className="text-xs text-muted-foreground mb-3">Crawl a website to add its content to the knowledge base.</p>
                      <div className="flex gap-3">
                        <div className="flex-1 relative">
                          <FiGlobe size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                          <input
                            type="url"
                            value={crawlUrl}
                            onChange={(e) => setCrawlUrl(e.target.value)}
                            placeholder="https://example.com"
                            className="w-full pl-9 pr-4 py-2 rounded-lg border border-border bg-input text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-[hsl(36,60%,31%)]"
                          />
                        </div>
                        <button
                          onClick={handleCrawl}
                          disabled={crawlLoading || !crawlUrl.trim()}
                          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[hsl(36,60%,31%)] text-[hsl(35,20%,95%)] text-sm font-medium hover:brightness-110 transition-all disabled:opacity-50"
                        >
                          {crawlLoading ? <FiLoader size={14} className="animate-spin" /> : <FiGlobe size={14} />}
                          Crawl
                        </button>
                      </div>
                    </div>

                    {/* Status */}
                    {kbError && (
                      <div className="p-3 rounded-lg bg-red-950/40 border border-red-800/30 text-sm text-red-300 flex items-center gap-2">
                        <FiX size={14} className="flex-shrink-0" />
                        <span className="flex-1">{kbError}</span>
                        <button onClick={() => setKbError(null)} className="text-red-400 hover:text-red-300 flex-shrink-0"><FiX size={12} /></button>
                      </div>
                    )}
                    {kbSuccess && (
                      <div className="p-3 rounded-lg bg-green-950/40 border border-green-800/30 text-sm text-green-300 flex items-center gap-2">
                        <FiZap size={14} className="flex-shrink-0" />
                        <span className="flex-1">{kbSuccess}</span>
                        <button onClick={() => setKbSuccess(null)} className="text-green-400 hover:text-green-300 flex-shrink-0"><FiX size={12} /></button>
                      </div>
                    )}

                    {/* Documents */}
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium">Documents</p>
                        <button onClick={loadKBDocuments} disabled={kbLoading} className="text-xs text-[hsl(36,60%,31%)] hover:underline disabled:opacity-50">
                          Refresh
                        </button>
                      </div>
                      {kbLoading ? (
                        <div className="space-y-2">
                          <SkeletonLine width="w-full" />
                          <SkeletonLine width="w-3/4" />
                          <SkeletonLine width="w-5/6" />
                        </div>
                      ) : kbDocuments.length === 0 ? (
                        <p className="text-sm text-muted-foreground py-3">No documents uploaded yet.</p>
                      ) : (
                        <div className="space-y-2">
                          {kbDocuments.map((doc, i) => (
                            <div key={doc.id || `doc_${i}`} className="flex items-center justify-between p-3 rounded-lg bg-secondary border border-border">
                              <div className="flex items-center gap-3 min-w-0">
                                <FiFile size={14} className="text-muted-foreground flex-shrink-0" />
                                <div className="min-w-0">
                                  <p className="text-sm text-foreground truncate">{doc.fileName}</p>
                                  <div className="flex items-center gap-2 mt-0.5">
                                    <span className="text-[10px] text-muted-foreground uppercase">{doc.fileType}</span>
                                    {doc.status && (
                                      <span className={cn('text-[10px] px-1.5 py-0.5 rounded-full', doc.status === 'active' ? 'bg-green-900/30 text-green-300' : doc.status === 'processing' ? 'bg-yellow-900/30 text-yellow-300' : 'bg-red-900/30 text-red-300')}>
                                        {doc.status}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              <button
                                onClick={() => handleDeleteDoc(doc.fileName)}
                                disabled={kbLoading}
                                className="text-muted-foreground hover:text-red-400 transition-colors flex-shrink-0 p-1"
                              >
                                <FiTrash2 size={14} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ======== CHAT ======== */}
            {screen === 'chat' && (
              <div className="flex flex-col h-full">
                <div className="px-6 py-3 border-b border-border bg-card flex items-center justify-between flex-shrink-0">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-[hsl(36,60%,31%)]/20 flex items-center justify-center">
                      <FiMessageSquare size={14} className="text-[hsl(36,60%,31%)]" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">Chat Support</h3>
                      <p className="text-[10px] text-muted-foreground">Session: {chatSessionId ? chatSessionId.slice(0, 20) : '--'}...</p>
                    </div>
                  </div>
                  <button onClick={endChat} className="px-3 py-1.5 rounded-lg border border-border text-xs text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors">
                    End Chat
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-6 space-y-4">
                  {chatMessages.length === 0 && (
                    <div className="flex flex-col items-center justify-center h-full text-center">
                      <div className="w-16 h-16 rounded-full bg-secondary flex items-center justify-center mb-4">
                        <FiMessageSquare size={24} className="text-muted-foreground" />
                      </div>
                      <h3 className="text-lg font-semibold text-foreground mb-2">Start a Conversation</h3>
                      <p className="text-sm text-muted-foreground max-w-sm">
                        Type your question below. Our AI support agent can help with billing, technical issues, product information, and more.
                      </p>
                    </div>
                  )}

                  {chatMessages.map((msg) => (
                    <div key={msg.id} className={cn('flex', msg.role === 'user' ? 'justify-end' : 'justify-start')}>
                      <div className={cn('max-w-[70%] rounded-lg p-4', msg.role === 'user' ? 'bg-[hsl(36,60%,31%)] text-[hsl(35,20%,95%)]' : 'bg-card border border-border')}>
                        {msg.role === 'agent' && (
                          <div className="flex items-center gap-2 mb-2 flex-wrap">
                            <div className="w-5 h-5 rounded-full bg-[hsl(36,60%,31%)]/20 flex items-center justify-center">
                              <FiZap size={10} className="text-[hsl(36,60%,31%)]" />
                            </div>
                            <span className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">Agent</span>
                            {msg.confidence && <ConfidenceBadge level={msg.confidence} />}
                            {msg.category && <CategoryBadge category={msg.category} />}
                          </div>
                        )}
                        {msg.role === 'agent' ? renderMarkdown(msg.text) : <p className="text-sm">{msg.text}</p>}
                        <p className={cn('text-[10px] mt-2 opacity-60')}>
                          {formatTime(msg.timestamp)}
                        </p>
                      </div>
                    </div>
                  ))}

                  {chatLoading && (
                    <div className="flex justify-start">
                      <div className="bg-card border border-border rounded-lg p-4 max-w-[70%]">
                        <div className="flex items-center gap-2 mb-2">
                          <div className="w-5 h-5 rounded-full bg-[hsl(36,60%,31%)]/20 flex items-center justify-center">
                            <FiZap size={10} className="text-[hsl(36,60%,31%)]" />
                          </div>
                          <span className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">Agent is typing</span>
                        </div>
                        <div className="flex gap-1.5">
                          <div className="w-2 h-2 rounded-full bg-muted-foreground/40 animate-bounce" style={{ animationDelay: '0ms' }} />
                          <div className="w-2 h-2 rounded-full bg-muted-foreground/40 animate-bounce" style={{ animationDelay: '150ms' }} />
                          <div className="w-2 h-2 rounded-full bg-muted-foreground/40 animate-bounce" style={{ animationDelay: '300ms' }} />
                        </div>
                      </div>
                    </div>
                  )}

                  {chatError && (
                    <div className="flex justify-center">
                      <div className="p-3 rounded-lg bg-red-950/40 border border-red-800/30 text-sm text-red-300 flex items-center gap-2">
                        <FiX size={14} />
                        <span>{chatError}</span>
                        <button onClick={() => setChatError(null)} className="ml-2 underline text-xs">Dismiss</button>
                      </div>
                    </div>
                  )}

                  <div ref={chatEndRef} />
                </div>

                <div className="p-4 border-t border-border bg-card flex-shrink-0">
                  <div className="flex gap-3 items-end">
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChatMessage() } }}
                      placeholder="Type your question..."
                      disabled={chatLoading}
                      className="flex-1 px-4 py-3 rounded-lg border border-border bg-input text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-[hsl(36,60%,31%)] disabled:opacity-50"
                    />
                    <button
                      onClick={sendChatMessage}
                      disabled={chatLoading || !chatInput.trim()}
                      className="p-3 rounded-lg bg-[hsl(36,60%,31%)] text-[hsl(35,20%,95%)] hover:brightness-110 transition-all disabled:opacity-50 flex-shrink-0"
                    >
                      {chatLoading ? <FiLoader size={18} className="animate-spin" /> : <FiSend size={18} />}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ======== VOICE ======== */}
            {screen === 'voice' && (
              <div className="flex flex-col h-full">
                <div className="px-6 py-3 border-b border-border bg-card flex items-center justify-between flex-shrink-0">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-[hsl(36,60%,31%)]/20 flex items-center justify-center">
                      <FiPhone size={14} className="text-[hsl(36,60%,31%)]" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">Voice Support</h3>
                      <p className="text-[10px] text-muted-foreground">
                        {voiceStatus === 'idle' && 'Ready to call'}
                        {voiceStatus === 'connecting' && 'Connecting...'}
                        {voiceStatus === 'connected' && 'Connected'}
                        {voiceStatus === 'error' && 'Connection error'}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex-1 flex flex-col items-center justify-center p-6">
                  {voiceStatus === 'idle' && (
                    <div className="text-center">
                      <div className="w-24 h-24 rounded-full bg-secondary border border-border flex items-center justify-center mx-auto mb-6">
                        <FiPhone size={36} className="text-muted-foreground" />
                      </div>
                      <h3 className="text-lg font-semibold text-foreground mb-2">Start a Voice Call</h3>
                      <p className="text-sm text-muted-foreground max-w-sm mb-6">
                        Speak directly with our AI support agent. Make sure your microphone is enabled.
                      </p>
                      <button
                        onClick={startVoiceCall}
                        className="px-6 py-3 rounded-lg bg-[hsl(36,60%,31%)] text-[hsl(35,20%,95%)] text-sm font-medium hover:brightness-110 transition-all flex items-center gap-2 mx-auto"
                      >
                        <FiPhoneCall size={16} />
                        Start Call
                      </button>
                    </div>
                  )}

                  {voiceStatus === 'connecting' && (
                    <div className="text-center">
                      <div className="w-24 h-24 rounded-full bg-secondary border border-border flex items-center justify-center mx-auto mb-6">
                        <FiLoader size={36} className="text-[hsl(36,60%,31%)] animate-spin" />
                      </div>
                      <h3 className="text-lg font-semibold text-foreground mb-2">Connecting...</h3>
                      <p className="text-sm text-muted-foreground">Setting up your voice session</p>
                    </div>
                  )}

                  {voiceStatus === 'connected' && (
                    <div className="text-center w-full max-w-lg">
                      <div className="mb-8">
                        <WaveformVisualizer active={true} />
                      </div>
                      <div className="flex items-center justify-center gap-2 mb-6">
                        <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                        <span className="text-sm text-foreground font-medium">
                          {isMuted ? 'Muted' : 'Listening...'}
                        </span>
                      </div>
                      <div className="flex items-center justify-center gap-6">
                        <button
                          onClick={toggleMute}
                          className={cn('w-14 h-14 rounded-full flex items-center justify-center transition-colors', isMuted ? 'bg-red-800 text-white' : 'bg-secondary border border-border text-foreground hover:bg-muted')}
                        >
                          {isMuted ? <FiMicOff size={20} /> : <FiMic size={20} />}
                        </button>
                        <button
                          onClick={endVoiceCall}
                          className="w-16 h-16 rounded-full bg-red-800 text-white flex items-center justify-center hover:bg-red-700 transition-colors"
                        >
                          <FiPhoneOff size={24} />
                        </button>
                      </div>
                    </div>
                  )}

                  {voiceStatus === 'error' && (
                    <div className="text-center">
                      <div className="w-24 h-24 rounded-full bg-red-950/30 flex items-center justify-center mx-auto mb-6">
                        <FiX size={36} className="text-red-400" />
                      </div>
                      <h3 className="text-lg font-semibold text-foreground mb-2">Connection Error</h3>
                      <p className="text-sm text-muted-foreground max-w-sm mb-6">
                        Could not establish voice connection. Please check your microphone permissions and try again.
                      </p>
                      <button
                        onClick={startVoiceCall}
                        className="px-6 py-3 rounded-lg bg-[hsl(36,60%,31%)] text-[hsl(35,20%,95%)] text-sm font-medium hover:brightness-110 transition-all"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                </div>

                {(voiceStatus === 'connected' || voiceTranscript.length > 0) && (
                  <div className="border-t border-border bg-card flex-shrink-0 max-h-64 overflow-y-auto">
                    <div className="px-5 py-3 border-b border-border">
                      <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium">Live Transcript</p>
                    </div>
                    <div className="p-5 space-y-3">
                      {voiceTranscript.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-2">Waiting for speech...</p>
                      ) : (
                        voiceTranscript.map((entry, i) => (
                          <div key={`vt_${i}`} className={cn('flex', entry.role === 'user' ? 'justify-end' : 'justify-start')}>
                            <div className={cn('max-w-[80%] rounded-lg px-3 py-2 text-sm', entry.role === 'user' ? 'bg-[hsl(36,60%,31%)] text-[hsl(35,20%,95%)]' : 'bg-secondary text-foreground')}>
                              {entry.text}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ======== HISTORY ======== */}
            {screen === 'history' && (
              <div className="p-6 space-y-5 max-w-4xl mx-auto">
                <div className="flex flex-col md:flex-row gap-3">
                  <div className="flex-1 relative">
                    <FiSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input
                      type="text"
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      placeholder="Search interactions..."
                      className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-border bg-input text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-[hsl(36,60%,31%)]"
                    />
                  </div>
                  <div className="flex gap-1 bg-secondary rounded-lg p-1 border border-border">
                    {(['all', 'chat', 'voice'] as const).map((f) => (
                      <button
                        key={f}
                        onClick={() => setHistoryFilter(f)}
                        className={cn('px-4 py-1.5 rounded-md text-xs font-medium transition-colors capitalize', historyFilter === f ? 'bg-[hsl(36,60%,31%)] text-[hsl(35,20%,95%)]' : 'text-muted-foreground hover:text-foreground')}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredInteractions.length === 0 ? (
                  <div className="bg-card border border-border rounded-lg p-12 text-center">
                    <FiClock size={32} className="mx-auto text-muted-foreground/30 mb-3" />
                    <p className="text-sm text-muted-foreground">
                      {historySearch ? 'No interactions match your search.' : 'No interactions yet -- start your first chat or call!'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filteredInteractions.map((interaction) => {
                      const isExpanded = expandedInteraction === interaction.id
                      return (
                        <div key={interaction.id} className="bg-card border border-border rounded-lg shadow-lg overflow-hidden">
                          <button
                            onClick={() => setExpandedInteraction(isExpanded ? null : interaction.id)}
                            className="w-full px-5 py-4 flex items-center gap-4 text-left hover:bg-secondary/50 transition-colors"
                          >
                            <div className="w-9 h-9 rounded-lg bg-secondary flex items-center justify-center flex-shrink-0">
                              {interaction.channel === 'chat' ? <FiMessageSquare size={16} className="text-muted-foreground" /> : <FiPhone size={16} className="text-muted-foreground" />}
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm text-foreground truncate">{interaction.preview}</p>
                              <p className="text-xs text-muted-foreground mt-0.5">{formatTime(interaction.startTime)}</p>
                            </div>
                            <span className="text-[10px] px-2 py-0.5 rounded-full border border-border bg-secondary text-muted-foreground flex-shrink-0">
                              {formatDuration(interaction.startTime, interaction.endTime)}
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded-full border border-border bg-secondary text-muted-foreground uppercase tracking-wider flex-shrink-0">
                              {interaction.channel}
                            </span>
                            {isExpanded ? <FiChevronUp size={16} className="text-muted-foreground flex-shrink-0" /> : <FiChevronDown size={16} className="text-muted-foreground flex-shrink-0" />}
                          </button>

                          {isExpanded && (
                            <div className="px-5 pb-5 border-t border-border">
                              <div className="pt-4 space-y-3 max-h-80 overflow-y-auto">
                                {Array.isArray(interaction.messages) && interaction.messages.map((msg) => (
                                  <div key={msg.id} className={cn('flex', msg.role === 'user' ? 'justify-end' : 'justify-start')}>
                                    <div className={cn('max-w-[75%] rounded-lg p-3', msg.role === 'user' ? 'bg-[hsl(36,60%,31%)]/15 border border-[hsl(36,60%,31%)]/30' : 'bg-secondary border border-border')}>
                                      {msg.role === 'agent' && (
                                        <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                                          <span className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">Agent</span>
                                          {msg.confidence && <ConfidenceBadge level={msg.confidence} />}
                                          {msg.category && <CategoryBadge category={msg.category} />}
                                        </div>
                                      )}
                                      <p className="text-sm text-foreground">{msg.text}</p>
                                      <p className="text-[10px] text-muted-foreground mt-1">{formatTime(msg.timestamp)}</p>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Agent Activity Panel */}
          {showActivityPanel && (
            <div className="w-80 border-l border-border flex-shrink-0 overflow-hidden bg-card">
              <AgentActivityPanel
                isConnected={agentActivity.isConnected}
                events={agentActivity.events}
                thinkingEvents={agentActivity.thinkingEvents}
                lastThinkingMessage={agentActivity.lastThinkingMessage}
                activeAgentId={agentActivity.activeAgentId}
                activeAgentName={agentActivity.activeAgentName}
                isProcessing={agentActivity.isProcessing}
                className="h-full rounded-none border-0 shadow-none"
              />
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
