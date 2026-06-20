'use client'

import React, { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/providers/AuthProvider'
import { createClient } from '@/lib/supabase/client'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import MobileLayout from '@/components/MobileLayout'
import { 
  ArrowLeft, Send, Image as ImageIcon, Smile, MoreVertical, 
  Trash2, Search, X, Shield, ShieldAlert, Loader2, Heart, Check, CheckCheck 
} from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { 
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger 
} from '@/components/ui/dropdown-menu'
import { toast } from 'sonner'
import Image from 'next/image'

// Emoji reaction list
const EMOJIS = ['❤️', '😂', '😮', '😢', '👍', '🔥']

interface MessageReaction {
  id: string
  message_id: string
  user_id: string
  reaction: string
}

interface Message {
  id: string
  conversation_id: string
  sender_id: string
  content: string | null
  message_type: 'text' | 'image'
  media_url: string | null
  is_read: boolean
  created_at: string
  reactions?: MessageReaction[]
}

interface PartnerProfile {
  id: string
  nickname: string
  avatar_url: string | null
  status_message: string | null
  online_status: boolean
  last_seen: string
}

export default function ChatRoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: conversationId } = React.use(params)
  const { user } = useAuth()
  const router = useRouter()
  const supabase = createClient()
  const queryClient = useQueryClient()

  const [messageText, setMessageText] = useState('')
  const [isTyping, setIsTyping] = useState(false)
  const [partnerTyping, setPartnerTyping] = useState(false)
  const [searchActive, setSearchActive] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [blocked, setBlocked] = useState(false)
  const [isBlockedByPartner, setIsBlockedByPartner] = useState(false)
  
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null)

  // 1. Fetch partner profile in this conversation
  const { data: partner, isLoading: isLoadingPartner } = useQuery<PartnerProfile | null>({
    queryKey: ['chat-partner', conversationId, user?.id],
    queryFn: async () => {
      if (!user) return null
      const { data, error } = await supabase
        .from('conversation_members')
        .select(`
          profiles:user_id (
            id,
            nickname,
            avatar_url,
            status_message,
            online_status,
            last_seen
          )
        `)
        .eq('conversation_id', conversationId)
        .neq('user_id', user.id)
        .maybeSingle()

      if (error) throw error
      return data ? (data.profiles as unknown as PartnerProfile) : null
    },
    enabled: !!user && !!conversationId,
  })

  // 2. Fetch connection blocked states
  const checkBlockState = async () => {
    if (!user || !partner) return
    
    // Check if I blocked partner
    const { data: myBlock } = await supabase
      .from('blocks')
      .select('id')
      .eq('blocker_id', user.id)
      .eq('blocked_id', partner.id)
      .maybeSingle()
    
    setBlocked(!!myBlock)

    // Check if partner blocked me
    const { data: partnerBlock } = await supabase
      .from('blocks')
      .select('id')
      .eq('blocker_id', partner.id)
      .eq('blocked_id', user.id)
      .maybeSingle()

    setIsBlockedByPartner(!!partnerBlock)
  }

  useEffect(() => {
    if (partner) {
      checkBlockState()
    }
  }, [partner])

  // 3. Fetch conversation messages
  const { data: messages = [], isLoading: isLoadingMessages } = useQuery<Message[]>({
    queryKey: ['messages', conversationId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('messages')
        .select(`
          *,
          reactions:message_reactions (
            id,
            message_id,
            user_id,
            reaction
          )
        `)
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true })

      if (error) throw error
      return (data as Message[]) || []
    },
    enabled: !!conversationId,
  })

  // Mark all unread messages in this conversation as read
  const markAsRead = async () => {
    if (!user || !conversationId) return
    await supabase
      .from('messages')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('conversation_id', conversationId)
      .neq('sender_id', user.id)
      .eq('is_read', false)
  }

  useEffect(() => {
    if (messages.length > 0) {
      markAsRead()
    }
  }, [messages, conversationId, user])

  // 4. Scroll to bottom of message list
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  useEffect(() => {
    if (messages.length > 0) {
      scrollToBottom()
    }
  }, [messages])

  // 5. Send message text mutation
  const sendMessageMutation = useMutation({
    mutationFn: async ({ text, type, mediaUrl }: { text: string | null; type: 'text' | 'image'; mediaUrl?: string }) => {
      if (!user) return
      const { error } = await supabase
        .from('messages')
        .insert({
          conversation_id: conversationId,
          sender_id: user.id,
          content: text,
          message_type: type,
          media_url: mediaUrl || null,
        })
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['messages', conversationId] })
      setMessageText('')
      // Stop typing status
      handleTypingStatus(false)
    },
    onError: () => {
      toast.error('Error al enviar el mensaje.')
    }
  })

  // 6. Delete message (unsend) mutation
  const deleteMessageMutation = useMutation({
    mutationFn: async (messageId: string) => {
      const { error } = await supabase
        .from('messages')
        .delete()
        .eq('id', messageId)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['messages', conversationId] })
      toast.success('Mensaje eliminado.')
    },
    onError: () => {
      toast.error('No se pudo eliminar el mensaje.')
    }
  })

  // 7. Add emoji reaction mutation
  const reactToMessageMutation = useMutation({
    mutationFn: async ({ messageId, emoji }: { messageId: string; emoji: string }) => {
      if (!user) return

      // Toggle reaction: delete if already exists with same emoji, or update/insert
      const { data: existingReaction } = await supabase
        .from('message_reactions')
        .select('id, reaction')
        .eq('message_id', messageId)
        .eq('user_id', user.id)
        .maybeSingle()

      if (existingReaction) {
        if (existingReaction.reaction === emoji) {
          // Delete
          const { error } = await supabase
            .from('message_reactions')
            .delete()
            .eq('id', existingReaction.id)
          if (error) throw error
        } else {
          // Update
          const { error } = await supabase
            .from('message_reactions')
            .update({ reaction: emoji })
            .eq('id', existingReaction.id)
          if (error) throw error
        }
      } else {
        // Insert
        const { error } = await supabase
          .from('message_reactions')
          .insert({
            message_id: messageId,
            user_id: user.id,
            reaction: emoji,
          })
        if (error) throw error
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['messages', conversationId] })
    }
  })

  // 8. Block / Unblock user mutation
  const blockUserMutation = useMutation({
    mutationFn: async () => {
      if (!user || !partner) return
      if (blocked) {
        // Unblock
        const { error } = await supabase
          .from('blocks')
          .delete()
          .eq('blocker_id', user.id)
          .eq('blocked_id', partner.id)
        if (error) throw error
      } else {
        // Block
        const { error } = await supabase
          .from('blocks')
          .insert({
            blocker_id: user.id,
            blocked_id: partner.id,
          })
        if (error) throw error
      }
    },
    onSuccess: () => {
      toast.success(blocked ? 'Usuario desbloqueado' : 'Usuario bloqueado')
      setBlocked(!blocked)
      checkBlockState()
    }
  })

  // Broadcast typing status
  const handleTypingStatus = (typing: boolean) => {
    if (!user || !conversationId) return
    
    // Broadcast message via realtime channel
    const typingChannel = supabase.channel(`typing:${conversationId}`)
    typingChannel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        typingChannel.send({
          type: 'broadcast',
          event: 'typing',
          payload: { user_id: user.id, is_typing: typing },
        })
      }
    })
  }

  // Monitor text changes and trigger typing broadcasts
  const onTextChange = (val: string) => {
    setMessageText(val)
    
    if (!isTyping) {
      setIsTyping(true)
      handleTypingStatus(true)
    }

    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current)
    }

    typingTimeoutRef.current = setTimeout(() => {
      setIsTyping(false)
      handleTypingStatus(false)
    }, 2000)
  }

  // Handle media file upload inside chat
  const handleMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !user) return

    const toastId = toast.loading('Subiendo imagen...')
    try {
      const fileExt = file.name.split('.').pop()
      const filePath = `${conversationId}/media-${Date.now()}.${fileExt}`

      // Upload file to Supabase storage 'chat-media'
      const { error: uploadError } = await supabase.storage
        .from('chat-media')
        .upload(filePath, file, { cacheControl: '3600', upsert: true })

      if (uploadError) throw uploadError

      // Get public URL
      const { data: urlData } = supabase.storage
        .from('chat-media')
        .getPublicUrl(filePath)

      const mediaUrl = urlData.publicUrl

      // Send image message
      sendMessageMutation.mutate({ text: null, type: 'image', mediaUrl })
      toast.success('Imagen enviada 📷', { id: toastId })
    } catch (err: any) {
      toast.error('Error al enviar la imagen.', { id: toastId })
    }
  }

  // Handle Form Submit
  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!messageText.trim()) return
    sendMessageMutation.mutate({ text: messageText.trim(), type: 'text' })
  }

  // Realtime messages subscription
  useEffect(() => {
    if (!conversationId || !user) return

    // 1. Subscribe to new messages, updates, and deletions
    const messageSub = supabase
      .channel(`chat-room-messages:${conversationId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conversationId}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ['messages', conversationId] })
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'message_reactions' },
        () => {
          queryClient.invalidateQueries({ queryKey: ['messages', conversationId] })
        }
      )
      .subscribe()

    // 2. Subscribe to typing broadcasts
    const typingChannel = supabase.channel(`typing:${conversationId}`)
    typingChannel
      .on('broadcast', { event: 'typing' }, (response: any) => {
        const payload = response.payload
        if (payload && payload.user_id !== user.id) {
          setPartnerTyping(payload.is_typing)
        }
      })
      .subscribe()

    // 3. Listen to online/offline state changes for the partner
    const profilesSub = supabase
      .channel(`partner-presence-${conversationId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles' },
        (payload: any) => {
          if (partner && payload.new.id === partner.id) {
            queryClient.invalidateQueries({ queryKey: ['chat-partner', conversationId, user.id] })
          }
        }
      )
      .subscribe()

    return () => {
      messageSub.unsubscribe()
      typingChannel.unsubscribe()
      profilesSub.unsubscribe()
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current)
    }
  }, [conversationId, user, queryClient, partner])

  // Filter messages if search is active
  const filteredMessages = messages.filter((msg) => {
    if (!searchActive || !searchQuery) return true
    return msg.content?.toLowerCase().includes(searchQuery.toLowerCase())
  })

  // Format helper for text query matching
  const renderMessageContent = (content: string) => {
    if (!searchActive || !searchQuery) return content

    const parts = content.split(new RegExp(`(${searchQuery})`, 'gi'))
    return (
      <>
        {parts.map((part, i) => 
          part.toLowerCase() === searchQuery.toLowerCase() ? (
            <mark key={i} className="bg-yellow-400 text-slate-900 rounded px-0.5 font-semibold">
              {part}
            </mark>
          ) : (
            part
          )
        )}
      </>
    )
  }

  return (
    <MobileLayout showNavbar={false}>
      {/* Chat header */}
      <header className="h-16 border-b border-slate-800 bg-[#0F172A]/90 backdrop-blur-md flex items-center justify-between px-4 sticky top-0 z-40 shrink-0 select-none">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <Button 
            variant="ghost" 
            size="icon" 
            onClick={() => router.push('/chats')}
            className="hover:bg-slate-850 h-9 w-9 text-slate-300 rounded-full shrink-0"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>

          {isLoadingPartner ? (
            <div className="h-9 w-9 bg-slate-800 rounded-full animate-pulse" />
          ) : partner ? (
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="relative shrink-0">
                <Avatar className="h-9 w-9 border border-slate-700 shadow-inner">
                  <AvatarImage src={partner.avatar_url || ''} className="object-cover" />
                  <AvatarFallback className="bg-violet-900 text-violet-200 font-bold text-sm">
                    {partner.nickname.replace('@', '').slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <span
                  className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border border-[#0F172A] ${
                    partner.online_status ? 'bg-emerald-500 animate-pulse' : 'bg-slate-500'
                  }`}
                />
              </div>

              <div className="min-w-0 flex-1">
                <h3 className="font-bold text-white text-[14px] truncate leading-tight">
                  {partner.nickname}
                </h3>
                <p className="text-[10px] text-slate-400 truncate leading-tight mt-0.5">
                  {partner.online_status ? 'En línea' : 'Desconectado'}
                </p>
              </div>
            </div>
          ) : (
            <span className="text-sm font-semibold">Conversación</span>
          )}
        </div>

        {/* Options / Action menu */}
        <div className="flex items-center gap-1 shrink-0">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setSearchActive(!searchActive)}
            className="hover:bg-slate-850 h-9 w-9 text-slate-300 rounded-full"
          >
            <Search className="h-5 w-5" />
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger className="hover:bg-slate-850 h-9 w-9 text-slate-300 rounded-full flex items-center justify-center cursor-pointer focus:outline-none shrink-0">
              <MoreVertical className="h-5 w-5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="bg-[#1E293B] border border-slate-800 text-white rounded-xl shadow-lg">
              <DropdownMenuItem 
                onClick={() => blockUserMutation.mutate()}
                className="hover:bg-slate-800 text-rose-400 font-semibold cursor-pointer py-2 rounded-lg flex items-center gap-2"
              >
                <Shield className="h-4 w-4" />
                {blocked ? 'Desbloquear pareja' : 'Bloquear pareja'}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Message search bar overlay */}
      {searchActive && (
        <div className="bg-[#0F172A] border-b border-slate-900 px-4 py-2.5 flex items-center justify-between gap-3 shrink-0 animate-in slide-in-from-top-3 duration-250 select-none">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-450" />
            <Input
              placeholder="Buscar mensajes..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="bg-slate-900 border-slate-800 text-xs pl-9 rounded-full h-8 focus-visible:ring-violet-500 text-white"
            />
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearchQuery('')
              setSearchActive(false)
            }}
            className="hover:bg-slate-850 h-8 px-2.5 text-xs text-slate-400 rounded-lg shrink-0"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}

      {/* Messages viewport */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-[#0A0E1A] flex flex-col">
        {isLoadingMessages ? (
          <div className="flex-1 flex justify-center items-center">
            <Loader2 className="h-8 w-8 text-violet-500 animate-spin" />
          </div>
        ) : filteredMessages.length === 0 ? (
          <div className="flex-1 flex flex-col justify-center items-center text-center p-6 select-none">
            <Heart className="h-10 w-10 text-violet-950 fill-violet-950/20 mb-3" />
            <p className="text-sm font-semibold text-slate-400">Comienza a chatear</p>
            <p className="text-xs text-slate-500 mt-1 max-w-[200px]">
              Tus mensajes están protegidos de extremo a extremo.
            </p>
          </div>
        ) : (
          filteredMessages.map((msg) => {
            const isMe = msg.sender_id === user?.id
            
            // Check reaction groups
            const reactionCountMap = (msg.reactions || []).reduce((acc, curr) => {
              acc[curr.reaction] = (acc[curr.reaction] || 0) + 1
              return acc
            }, {} as Record<string, number>)

            return (
              <div
                key={msg.id}
                className={`flex flex-col group max-w-[80%] ${
                  isMe ? 'self-end items-end' : 'self-start items-start'
                }`}
              >
                {/* Bubble Container */}
                <div className="relative">
                  {/* Reaction Selector (popover on hover/hold) */}
                  <div className="absolute -top-9 z-10 hidden group-hover:flex bg-slate-900 border border-slate-700 rounded-full px-2 py-1 shadow-xl gap-1.5 animate-in fade-in-0 slide-in-from-bottom-2 duration-150">
                    {EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        onClick={() => reactToMessageMutation.mutate({ messageId: msg.id, emoji })}
                        className="text-sm hover:scale-130 transition-transform cursor-pointer"
                      >
                        {emoji}
                      </button>
                    ))}
                    {isMe && (
                      <button
                        onClick={() => {
                          if (confirm('¿Eliminar este mensaje?')) {
                            deleteMessageMutation.mutate(msg.id)
                          }
                        }}
                        className="p-0.5 hover:text-rose-400 text-slate-450 ml-1 cursor-pointer transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Bubble content */}
                  <div
                    className={`px-4 py-2.5 rounded-2xl shadow-md text-[14px] leading-relaxed break-words ${
                      isMe
                        ? 'bg-violet-600 text-white rounded-tr-none'
                        : 'bg-slate-800 text-slate-100 rounded-tl-none'
                    }`}
                  >
                    {msg.message_type === 'image' ? (
                      <div className="relative rounded-lg overflow-hidden border border-slate-700 max-w-[240px] aspect-square bg-slate-900 flex items-center justify-center">
                        <Image
                          src={msg.media_url || ''}
                          alt="Shared media"
                          fill
                          className="object-cover cursor-pointer hover:scale-103 transition-transform"
                          sizes="(max-width: 240px) 100vw, 240px"
                        />
                      </div>
                    ) : (
                      <p>{renderMessageContent(msg.content || '')}</p>
                    )}

                    {/* Footer indicators */}
                    <div className="flex items-center justify-end gap-1.5 mt-1 text-[9px] text-white/50 select-none">
                      <span>
                        {new Date(msg.created_at).toLocaleTimeString('es-ES', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      {isMe && (
                        <span>
                          {msg.is_read ? (
                            <CheckCheck className="h-3 w-3 text-violet-200 fill-none" />
                          ) : (
                            <Check className="h-3 w-3 text-white/50 fill-none" />
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Reaction badge display */}
                  {Object.keys(reactionCountMap).length > 0 && (
                    <div className={`absolute -bottom-2 flex gap-0.5 bg-slate-800 border border-slate-750 px-1.5 py-0.5 rounded-full shadow-md text-[10px] select-none ${
                      isMe ? 'right-2' : 'left-2'
                    }`}>
                      {Object.entries(reactionCountMap).map(([emoji, count]) => (
                        <span key={emoji} className="flex items-center gap-0.5">
                          {emoji}
                          {count > 1 && <span className="text-[8px] font-semibold text-slate-400">{count}</span>}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )
          })
        )}

        {/* Real-time typing indicators */}
        {partnerTyping && partner && (
          <div className="self-start flex items-center gap-2 text-slate-400 select-none pl-1 animate-in fade-in-0 duration-200">
            <Avatar className="h-6 w-6 border border-slate-800">
              <AvatarImage src={partner.avatar_url || ''} className="object-cover" />
              <AvatarFallback className="bg-violet-900 text-violet-200 font-bold text-[8px]">
                {partner.nickname.replace('@', '').slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="bg-slate-850 px-3 py-1.5 rounded-2xl rounded-tl-none text-xs flex items-center gap-1.5">
              <span>{partner.nickname} está escribiendo</span>
              <div className="flex gap-1">
                <span className="h-1.5 w-1.5 bg-slate-400 rounded-full animate-bounce duration-300 [animation-delay:-0.3s]"></span>
                <span className="h-1.5 w-1.5 bg-slate-400 rounded-full animate-bounce duration-300 [animation-delay:-0.15s]"></span>
                <span className="h-1.5 w-1.5 bg-slate-400 rounded-full animate-bounce duration-300"></span>
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input panel bottom */}
      <footer className="bg-[#0F172A] border-t border-slate-900 px-3 py-2.5 shrink-0">
        {blocked ? (
          <div className="flex items-center justify-center p-3 bg-slate-900 border border-slate-800 rounded-xl gap-2 select-none">
            <ShieldAlert className="h-4 w-4 text-rose-450" />
            <span className="text-xs font-semibold text-slate-400">Has bloqueado a este usuario.</span>
            <Button
              variant="link"
              onClick={() => blockUserMutation.mutate()}
              className="text-violet-400 font-semibold p-0 h-auto text-xs"
            >
              Desbloquear
            </Button>
          </div>
        ) : isBlockedByPartner ? (
          <div className="flex items-center justify-center p-3 bg-slate-900 border border-slate-800 rounded-xl gap-2 select-none">
            <ShieldAlert className="h-4 w-4 text-rose-450" />
            <span className="text-xs font-semibold text-slate-400">No puedes enviar mensajes en este canal.</span>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="flex items-center gap-2">
            <input
              type="file"
              accept="image/*"
              ref={fileInputRef}
              onChange={handleMediaUpload}
              className="hidden"
            />
            
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => fileInputRef.current?.click()}
              className="hover:bg-slate-850 text-slate-400 hover:text-white rounded-full shrink-0"
            >
              <ImageIcon className="h-5.5 w-5.5" />
            </Button>

            <Input
              type="text"
              placeholder="Escribe un mensaje..."
              value={messageText}
              onChange={(e) => onTextChange(e.target.value)}
              className="bg-slate-900/60 border-slate-800 text-sm focus-visible:ring-violet-500 text-white rounded-xl h-11 px-4 flex-1"
            />

            <Button
              type="submit"
              disabled={!messageText.trim() || sendMessageMutation.isPending}
              className="bg-violet-600 hover:bg-violet-700 disabled:bg-slate-800 disabled:text-slate-500 rounded-xl h-11 px-4 transition-colors font-bold text-white shrink-0"
            >
              <Send className="h-4 w-4" />
            </Button>
          </form>
        )}
      </footer>
    </MobileLayout>
  )
}
