'use client'

import { useEffect, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/providers/AuthProvider'
import { createClient } from '@/lib/supabase/client'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import MobileLayout from '@/components/MobileLayout'
import { Heart, Search, Check, CheckCheck, Loader2 } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { formatDistanceToNow } from 'date-fns'
import { es } from 'date-fns/locale'

interface UserChatItem {
  userId: string
  nickname: string
  avatar_url: string | null
  status_message: string | null
  online_status: boolean
  last_seen: string
  conversationId: string | null
  lastMessage: {
    content: string | null
    created_at: string
    message_type: string
    sender_id: string
    is_read: boolean
  } | null
  unreadCount: number
}

export default function ChatsPage() {
  const { user } = useAuth()
  const router = useRouter()
  const supabase = createClient()
  const queryClient = useQueryClient()
  const [searchQuery, setSearchQuery] = useState('')
  const [navigating, setNavigating] = useState<string | null>(null)

  // Fetch all users + their conversation state with current user
  const { data: users = [], isLoading } = useQuery<UserChatItem[]>({
    queryKey: ['all-users-chat', user?.id],
    queryFn: async () => {
      if (!user) return []

      // 1. Get all profiles except self
      const { data: profiles, error: profilesError } = await supabase
        .from('profiles')
        .select('id, nickname, avatar_url, status_message, online_status, last_seen')
        .neq('id', user.id)
        .order('nickname')

      if (profilesError) throw profilesError
      if (!profiles || profiles.length === 0) return []

      // 2. Get all conversations current user is part of
      const { data: myMemberships } = await supabase
        .from('conversation_members')
        .select('conversation_id')
        .eq('user_id', user.id)

      const myConvIds = (myMemberships || []).map((m: any) => m.conversation_id)

      // 3. For each profile, find if there's a shared conversation
      const items: UserChatItem[] = await Promise.all(
        profiles.map(async (profile: any) => {
          let conversationId: string | null = null
          let lastMessage = null
          let unreadCount = 0

          if (myConvIds.length > 0) {
            // Find conversation shared with this profile
            const { data: sharedConv } = await supabase
              .from('conversation_members')
              .select('conversation_id')
              .eq('user_id', profile.id)
              .in('conversation_id', myConvIds)
              .limit(1)
              .maybeSingle()

            if (sharedConv) {
              conversationId = sharedConv.conversation_id

              // Fetch last message
              const { data: lastMsg } = await supabase
                .from('messages')
                .select('content, created_at, message_type, sender_id, is_read')
                .eq('conversation_id', conversationId)
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle()

              lastMessage = lastMsg || null

              // Fetch unread count
              const { count } = await supabase
                .from('messages')
                .select('*', { count: 'exact', head: true })
                .eq('conversation_id', conversationId)
                .eq('is_read', false)
                .neq('sender_id', user.id)

              unreadCount = count || 0
            }
          }

          return {
            userId: profile.id,
            nickname: profile.nickname,
            avatar_url: profile.avatar_url,
            status_message: profile.status_message,
            online_status: profile.online_status,
            last_seen: profile.last_seen,
            conversationId,
            lastMessage,
            unreadCount,
          }
        })
      )

      // Sort: conversations with messages first (by last message date), then rest alphabetically
      return items.sort((a, b) => {
        const timeA = a.lastMessage ? new Date(a.lastMessage.created_at).getTime() : 0
        const timeB = b.lastMessage ? new Date(b.lastMessage.created_at).getTime() : 0
        if (timeA !== timeB) return timeB - timeA
        return a.nickname.localeCompare(b.nickname)
      })
    },
    enabled: !!user,
  })

  // Real-time listener
  useEffect(() => {
    if (!user) return

    const messageSub = supabase
      .channel('chat-list-messages')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => {
        queryClient.invalidateQueries({ queryKey: ['all-users-chat', user.id] })
      })
      .subscribe()

    const profileSub = supabase
      .channel('chat-list-profiles')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles' }, () => {
        queryClient.invalidateQueries({ queryKey: ['all-users-chat', user.id] })
      })
      .subscribe()

    return () => {
      messageSub.unsubscribe()
      profileSub.unsubscribe()
    }
  }, [user, queryClient])

  const handleOpenChat = useCallback(async (item: UserChatItem) => {
    if (!user || navigating) return
    setNavigating(item.userId)

    try {
      if (item.conversationId) {
        router.push(`/chats/${item.conversationId}`)
        return
      }

      // Create conversation via RPC
      const { data: convId, error } = await supabase.rpc('get_or_create_conversation', {
        other_user_id: item.userId,
      })

      if (error) throw error

      queryClient.invalidateQueries({ queryKey: ['all-users-chat', user.id] })
      router.push(`/chats/${convId}`)
    } catch (err: any) {
      console.error('Error opening chat:', err)
      setNavigating(null)
    }
  }, [user, navigating, router, supabase, queryClient])

  const formatTime = (dateString: string) => {
    try {
      return formatDistanceToNow(new Date(dateString), { addSuffix: false, locale: es })
    } catch {
      return ''
    }
  }

  const filtered = users.filter((u) =>
    u.nickname.toLowerCase().includes(searchQuery.toLowerCase())
  )

  return (
    <MobileLayout showNavbar={true} title="SoulChat">
      {/* Search Bar */}
      <div className="p-4 bg-[#0F172A] sticky top-0 z-10 border-b border-slate-900 select-none">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <Input
            placeholder="Buscar usuario..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-900/60 border-slate-800 text-sm pl-9 rounded-full focus-visible:ring-violet-500 text-white"
          />
        </div>
      </div>

      {/* List */}
      <div className="flex-1 px-2 py-3 overflow-y-auto">
        {isLoading ? (
          <div className="space-y-3 p-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3 animate-pulse">
                <div className="w-12 h-12 bg-slate-800 rounded-full shrink-0" />
                <div className="flex-1 space-y-2 py-1">
                  <div className="h-4 bg-slate-800 rounded w-1/3" />
                  <div className="h-3 bg-slate-800 rounded w-2/3" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-center p-8 mt-12 select-none">
            <div className="w-20 h-20 rounded-full bg-violet-950/40 border border-violet-500/30 flex items-center justify-center mb-6">
              <Heart className="h-10 w-10 text-violet-400 fill-violet-400/20 animate-pulse" />
            </div>
            <h2 className="text-xl font-bold text-white mb-2">
              {searchQuery ? 'Sin resultados' : 'Aún no hay usuarios'}
            </h2>
            <p className="text-sm text-slate-400 max-w-xs">
              {searchQuery
                ? 'No hay usuarios con ese nombre.'
                : 'Cuando otros usuarios se registren, aparecerán aquí automáticamente.'}
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            {filtered.map((item) => {
              const isOnline = item.online_status
              const unread = item.unreadCount > 0
              const isNavigatingThis = navigating === item.userId

              return (
                <div
                  key={item.userId}
                  onClick={() => handleOpenChat(item)}
                  className="flex items-center gap-3.5 p-3 rounded-2xl hover:bg-slate-800/40 cursor-pointer transition-all duration-150 active:scale-[0.98] active:bg-slate-800"
                >
                  {/* Avatar */}
                  <div className="relative shrink-0">
                    <Avatar className="h-13 w-13 border border-slate-800 shadow-inner" style={{ width: 52, height: 52 }}>
                      <AvatarImage src={item.avatar_url || ''} className="object-cover" />
                      <AvatarFallback className="bg-violet-900 text-violet-200 font-bold text-base">
                        {item.nickname.replace('@', '').slice(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    {/* Online dot */}
                    <span
                      className={`absolute bottom-0.5 right-0.5 h-3 w-3 rounded-full border-2 border-[#0F172A] transition-colors ${
                        isOnline ? 'bg-emerald-500' : 'bg-slate-600'
                      }`}
                    />
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between items-baseline mb-0.5">
                      <h3 className={`font-semibold text-[15px] truncate ${unread ? 'text-white' : 'text-slate-100'}`}>
                        {item.nickname}
                      </h3>
                      {item.lastMessage && (
                        <span className="text-[11px] text-slate-500 font-medium shrink-0 ml-2">
                          {formatTime(item.lastMessage.created_at)}
                        </span>
                      )}
                    </div>

                    <div className="flex justify-between items-center">
                      <div className="flex items-center gap-1 min-w-0 flex-1">
                        {item.lastMessage && item.lastMessage.sender_id === user?.id && (
                          <span className="shrink-0">
                            {item.lastMessage.is_read ? (
                              <CheckCheck className="h-3.5 w-3.5 text-violet-400" />
                            ) : (
                              <Check className="h-3.5 w-3.5 text-slate-500" />
                            )}
                          </span>
                        )}
                        <p className={`text-sm truncate ${unread ? 'text-white font-medium' : 'text-slate-500'}`}>
                          {isNavigatingThis ? (
                            <span className="flex items-center gap-1.5 text-violet-400">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              Abriendo...
                            </span>
                          ) : item.lastMessage ? (
                            item.lastMessage.message_type === 'image' ? '📷 Foto' : item.lastMessage.content
                          ) : (
                            <span className="text-slate-600 italic">
                              {item.conversationId ? 'Sin mensajes aún' : 'Toca para iniciar conversación'}
                            </span>
                          )}
                        </p>
                      </div>

                      {unread && (
                        <Badge className="bg-violet-600 hover:bg-violet-600 rounded-full h-5 min-w-[20px] flex items-center justify-center text-[11px] font-bold text-white shrink-0 ml-2">
                          {item.unreadCount}
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </MobileLayout>
  )
}
