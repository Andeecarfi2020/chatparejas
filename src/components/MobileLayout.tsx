'use client'

import { type ReactNode, useEffect, useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { useAuth } from '@/providers/AuthProvider'
import { createClient } from '@/lib/supabase/client'
import { MessageCircle, Heart, User, Bell } from 'lucide-react'
import { cn } from '@/lib/utils'

interface MobileLayoutProps {
  children: ReactNode
  showNavbar?: boolean
  title?: string
}

export default function MobileLayout({ children, showNavbar = true, title }: MobileLayoutProps) {
  const { user, loading } = useAuth()
  const router = useRouter()
  const pathname = usePathname()
  const supabase = createClient()

  const [unreadMessages, setUnreadMessages] = useState(0)
  const [pendingRequests, setPendingRequests] = useState(0)

  // Fetch badges data
  const fetchBadgeCounts = async () => {
    if (!user) return

    try {
      // 1. Fetch unread messages count
      const { count: unreadMsgsCount, error: msgError } = await supabase
        .from('messages')
        .select('*', { count: 'exact', head: true })
        .eq('is_read', false)
        .neq('sender_id', user.id)

      if (!msgError && unreadMsgsCount !== null) {
        setUnreadMessages(unreadMsgsCount)
      }

      // 2. Fetch pending friend requests
      const { count: pendingReqCount, error: reqError } = await supabase
        .from('friend_requests')
        .select('*', { count: 'exact', head: true })
        .eq('receiver_id', user.id)
        .eq('status', 'pending')

      if (!reqError && pendingReqCount !== null) {
        setPendingRequests(pendingReqCount)
      }
    } catch (err) {
      console.error('Error fetching badge counts:', err)
    }
  }

  useEffect(() => {
    if (!user) return

    fetchBadgeCounts()

    // Subscribe to messages changes to update badges
    const messagesChannel = supabase
      .channel('navbar-messages-changes')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        () => fetchBadgeCounts()
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages' },
        () => fetchBadgeCounts()
      )
      .subscribe()

    // Subscribe to friend request changes
    const requestsChannel = supabase
      .channel('navbar-requests-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'friend_requests' },
        () => fetchBadgeCounts()
      )
      .subscribe()

    return () => {
      messagesChannel.unsubscribe()
      requestsChannel.unsubscribe()
    }
  }, [user])

  if (loading) {
    return (
      <div suppressHydrationWarning className="flex items-center justify-center min-h-screen bg-[#0F172A]">
        <div suppressHydrationWarning className="flex flex-col items-center gap-4">
          <div suppressHydrationWarning className="relative">
            <div suppressHydrationWarning className="h-16 w-16 rounded-full border-t-2 border-b-2 border-violet-500 animate-spin"></div>
            <Heart className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 text-violet-500 animate-pulse h-6 w-6" />
          </div>
          <span className="text-violet-400 font-medium text-sm tracking-wide">Cargando SoulChat...</span>
        </div>
      </div>
    )
  }

  return (
    <div suppressHydrationWarning className="min-h-screen w-full bg-[#090D16] flex justify-center items-center py-0 sm:py-4">
      {/* Phone Mockup Frame Container */}
      <div suppressHydrationWarning className="w-full max-w-md h-screen sm:h-[840px] bg-[#0F172A] sm:rounded-[36px] sm:border-[8px] sm:border-slate-800 shadow-2xl relative overflow-hidden flex flex-col">
        {/* Top Header */}
        {showNavbar && (
          <header className="h-16 border-b border-slate-800 bg-[#0F172A]/90 backdrop-blur-md flex items-center justify-between px-6 sticky top-0 z-40 select-none">
            <div className="flex items-center gap-2">
              <span className="text-xl font-bold tracking-tight bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent">
                {title || 'SoulChat'}
              </span>
              <Heart className="h-4 w-4 text-violet-500 fill-violet-500 animate-pulse" />
            </div>
            
            <div className="relative flex items-center gap-3">
              <button 
                onClick={() => router.push('/connect')} 
                className="p-2 hover:bg-slate-800 rounded-full transition-colors relative"
              >
                <Bell className="h-5 w-5 text-slate-300" />
                {pendingRequests > 0 && (
                  <span className="absolute top-1.5 right-1.5 h-2 w-2 bg-rose-500 rounded-full animate-ping" />
                )}
              </button>
            </div>
          </header>
        )}

        {/* Dynamic Main Body Content */}
        <div suppressHydrationWarning className="flex-1 overflow-y-auto min-h-0 bg-[#0F172A] flex flex-col">
          {children}
        </div>

        {/* Bottom Tab Bar navigation */}
        {showNavbar && (
          <nav className="h-16 border-t border-slate-800 bg-[#0F172A]/95 backdrop-blur-md flex items-center justify-around px-2 pb-safe sticky bottom-0 z-40">
            {/* Chats Tab */}
            <button
              onClick={() => router.push('/chats')}
              className={cn(
                "flex flex-col items-center justify-center flex-1 py-1 text-xs gap-1 transition-colors relative",
                pathname.startsWith('/chats') ? "text-violet-400 font-semibold" : "text-slate-400 hover:text-slate-200"
              )}
            >
              <div className="relative">
                <MessageCircle className="h-5 w-5" />
                {unreadMessages > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-violet-600 px-1 text-[10px] font-bold text-white leading-none">
                    {unreadMessages}
                  </span>
                )}
              </div>
              <span>Chats</span>
            </button>

            {/* Connect Tab */}
            <button
              onClick={() => router.push('/connect')}
              className={cn(
                "flex flex-col items-center justify-center flex-1 py-1 text-xs gap-1 transition-colors relative",
                pathname === '/connect' ? "text-violet-400 font-semibold" : "text-slate-400 hover:text-slate-200"
              )}
            >
              <div className="relative">
                <Heart className="h-5 w-5" />
                {pendingRequests > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white leading-none">
                    {pendingRequests}
                  </span>
                )}
              </div>
              <span>Conectar</span>
            </button>

            {/* Profile Tab */}
            <button
              onClick={() => router.push('/profile')}
              className={cn(
                "flex flex-col items-center justify-center flex-1 py-1 text-xs gap-1 transition-colors relative",
                pathname === '/profile' ? "text-violet-400 font-semibold" : "text-slate-400 hover:text-slate-200"
              )}
            >
              <User className="h-5 w-5" />
              <span>Perfil</span>
            </button>
          </nav>
        )}
      </div>
    </div>
  )
}
