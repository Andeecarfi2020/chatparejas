'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/providers/AuthProvider'
import { createClient } from '@/lib/supabase/client'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import MobileLayout from '@/components/MobileLayout'
import { Search, Heart, UserCheck, UserPlus, UserX, Clock, Loader2, Send } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'

interface SearchedProfile {
  id: string
  nickname: string
  email: string
  avatar_url: string | null
  status_message: string | null
  online_status: boolean
}

interface FriendRequest {
  id: string
  sender_id: string
  receiver_id: string
  status: 'pending' | 'accepted' | 'rejected'
  created_at: string
  sender?: SearchedProfile
  receiver?: SearchedProfile
}

export default function ConnectPage() {
  const { user } = useAuth()
  const router = useRouter()
  const supabase = createClient()
  const queryClient = useQueryClient()
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  // Debounce search query
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim())
    }, 400)
    return () => clearTimeout(timer)
  }, [searchQuery])

  // Query: Fetch friend requests (incoming & outgoing)
  const { data: requests = { incoming: [], outgoing: [] }, isLoading: isLoadingRequests } = useQuery<{
    incoming: FriendRequest[]
    outgoing: FriendRequest[]
  }>({
    queryKey: ['friend-requests', user?.id],
    queryFn: async () => {
      if (!user) return { incoming: [], outgoing: [] }

      // Fetch incoming
      const { data: incoming, error: incError } = await supabase
        .from('friend_requests')
        .select(`
          *,
          sender:profiles!friend_requests_sender_id_fkey (
            id,
            nickname,
            avatar_url,
            status_message,
            online_status
          )
        `)
        .eq('receiver_id', user.id)
        .eq('status', 'pending')

      if (incError) throw incError

      // Fetch outgoing
      const { data: outgoing, error: outError } = await supabase
        .from('friend_requests')
        .select(`
          *,
          receiver:profiles!friend_requests_receiver_id_fkey (
            id,
            nickname,
            avatar_url,
            status_message,
            online_status
          )
        `)
        .eq('sender_id', user.id)
        .eq('status', 'pending')

      if (outError) throw outError

      return {
        incoming: (incoming as FriendRequest[]) || [],
        outgoing: (outgoing as FriendRequest[]) || [],
      }
    },
    enabled: !!user,
  })

  // Query: Search for profiles
  const { data: searchResults = [], isFetching: isSearching } = useQuery<SearchedProfile[]>({
    queryKey: ['search-profiles', debouncedSearch, user?.id],
    queryFn: async () => {
      if (!debouncedSearch || !user) return []

      const { data, error } = await supabase
        .from('profiles')
        .select('id, nickname, email, avatar_url, status_message, online_status')
        .or(`nickname.ilike.%${debouncedSearch}%,email.ilike.%${debouncedSearch}%`)
        .neq('id', user.id) // Do not include current user
        .limit(8)

      if (error) throw error
      return (data as SearchedProfile[]) || []
    },
    enabled: !!debouncedSearch && !!user,
  })

  // Fetch all connections (already accepted) to compare states
  const { data: relationships = [] } = useQuery<string[]>({
    queryKey: ['relationships', user?.id],
    queryFn: async () => {
      if (!user) return []
      const { data, error } = await supabase
        .from('friendships')
        .select('user_id_1, user_id_2')
        .or(`user_id_1.eq.${user.id},user_id_2.eq.${user.id}`)

      if (error) throw error
      return (data || []).map((f: any) => 
        f.user_id_1 === user.id ? f.user_id_2 : f.user_id_1
      )
    },
    enabled: !!user,
  })

  // Mutation: Send connection request
  const sendRequestMutation = useMutation({
    mutationFn: async (receiverId: string) => {
      if (!user) return
      const { error } = await supabase
        .from('friend_requests')
        .insert({
          sender_id: user.id,
          receiver_id: receiverId,
          status: 'pending',
        })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('¡Solicitud de conexión enviada! 💖')
      queryClient.invalidateQueries({ queryKey: ['friend-requests', user?.id] })
      queryClient.invalidateQueries({ queryKey: ['search-profiles', debouncedSearch] })
    },
    onError: (error: any) => {
      toast.error(error.message || 'Error al enviar la solicitud.')
    },
  })

  // Mutation: Handle connection request action (accept or reject)
  const handleRequestMutation = useMutation({
    mutationFn: async ({ requestId, action }: { requestId: string; action: 'accepted' | 'rejected' }) => {
      const { error } = await supabase
        .from('friend_requests')
        .update({ status: action })
        .eq('id', requestId)
      
      if (error) throw error
    },
    onSuccess: (_, variables) => {
      if (variables.action === 'accepted') {
        toast.success('¡Conexión aceptada! Canal de chat creado 💖')
        // Invalidate chats query to update the chats dashboard list
        queryClient.invalidateQueries({ queryKey: ['chats', user?.id] })
      } else {
        toast.success('Solicitud rechazada.')
      }
      queryClient.invalidateQueries({ queryKey: ['friend-requests', user?.id] })
      queryClient.invalidateQueries({ queryKey: ['relationships', user?.id] })
      queryClient.invalidateQueries({ queryKey: ['search-profiles', debouncedSearch] })
    },
    onError: (error: any) => {
      toast.error(error.message || 'Error al procesar la solicitud.')
    },
  })

  const getConnectionStatus = (profileId: string) => {
    if (relationships.includes(profileId)) {
      return 'connected'
    }

    // Check incoming requests
    const incomingPending = requests.incoming.find((r) => r.sender_id === profileId)
    if (incomingPending) {
      return { status: 'incoming_pending', requestId: incomingPending.id }
    }

    // Check outgoing requests
    const outgoingPending = requests.outgoing.find((r) => r.receiver_id === profileId)
    if (outgoingPending) {
      return 'outgoing_pending'
    }

    return 'none'
  }

  // Subscribe to real-time changes
  useEffect(() => {
    if (!user) return

    const requestsSub = supabase
      .channel('connect-requests-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'friend_requests' },
        () => {
          queryClient.invalidateQueries({ queryKey: ['friend-requests', user.id] })
          queryClient.invalidateQueries({ queryKey: ['relationships', user.id] })
        }
      )
      .subscribe()

    return () => {
      requestsSub.unsubscribe()
    }
  }, [user, queryClient])

  return (
    <MobileLayout showNavbar={true} title="Conectar">
      <div className="flex-1 flex flex-col p-4 space-y-6 select-none overflow-y-auto">
        
        {/* Search Section */}
        <div className="space-y-3">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Search className="h-5 w-5 text-violet-400" />
            Buscar Pareja
          </h2>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Buscar por nickname o correo..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-900 border-slate-800 text-sm pl-9 rounded-xl focus-visible:ring-violet-500 text-white"
            />
          </div>

          {/* Search Results */}
          {debouncedSearch && (
            <div className="space-y-2 mt-3 animate-in fade-in-50 duration-200">
              <span className="text-xs font-semibold text-slate-400">Resultados de búsqueda</span>
              
              {isSearching ? (
                <div className="flex justify-center p-6">
                  <Loader2 className="h-6 w-6 text-violet-500 animate-spin" />
                </div>
              ) : searchResults.length === 0 ? (
                <div className="p-4 bg-slate-900/50 rounded-xl border border-slate-800 text-center text-sm text-slate-400">
                  No se encontraron usuarios con ese nickname o correo.
                </div>
              ) : (
                <div className="space-y-2">
                  {searchResults.map((profile) => {
                    const status = getConnectionStatus(profile.id)

                    return (
                      <Card key={profile.id} className="bg-slate-900 border-slate-800/80 shadow-md">
                        <CardContent className="flex items-center justify-between p-3.5">
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar className="h-10 w-10 border border-slate-700">
                              <AvatarImage src={profile.avatar_url || ''} className="object-cover" />
                              <AvatarFallback className="bg-violet-900 text-violet-200 font-bold">
                                {profile.nickname.replace('@', '').slice(0, 2).toUpperCase()}
                              </AvatarFallback>
                            </Avatar>
                            <div className="min-w-0">
                              <p className="font-semibold text-sm text-white truncate">{profile.nickname}</p>
                              <p className="text-xs text-slate-400 truncate mt-0.5">{profile.status_message || 'Sin estado'}</p>
                            </div>
                          </div>

                          {/* Action Button depending on connection status */}
                          <div>
                            {status === 'connected' && (
                              <Badge className="bg-violet-500/20 text-violet-300 border border-violet-500/30 gap-1 rounded-full px-2.5 py-1">
                                <UserCheck className="h-3 w-3" />
                                Conectado
                              </Badge>
                            )}

                            {status === 'outgoing_pending' && (
                              <Badge className="bg-slate-800 text-slate-400 border border-slate-700/80 gap-1 rounded-full px-2.5 py-1">
                                <Clock className="h-3 w-3" />
                                Pendiente
                              </Badge>
                            )}

                            {typeof status === 'object' && status.status === 'incoming_pending' && (
                              <div className="flex items-center gap-1.5">
                                <Button
                                  size="sm"
                                  onClick={() => handleRequestMutation.mutate({ requestId: status.requestId, action: 'accepted' })}
                                  disabled={handleRequestMutation.isPending}
                                  className="bg-violet-600 hover:bg-violet-700 h-8 rounded-lg px-3 py-1 font-semibold text-xs text-white"
                                >
                                  Aceptar
                                </Button>
                              </div>
                            )}

                            {status === 'none' && (
                              <Button
                                size="sm"
                                onClick={() => sendRequestMutation.mutate(profile.id)}
                                disabled={sendRequestMutation.isPending}
                                className="bg-violet-600 hover:bg-violet-700 h-8 rounded-lg px-3 py-1 font-semibold text-xs text-white flex items-center gap-1"
                              >
                                <UserPlus className="h-3.5 w-3.5" />
                                Conectar
                              </Button>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Requests Management Panel */}
        <div className="flex-1 flex flex-col space-y-3">
          <Tabs defaultValue="incoming" className="w-full flex-1 flex flex-col">
            <TabsList className="bg-slate-900 border border-slate-800 grid grid-cols-2 rounded-xl p-1 shrink-0 h-11">
              <TabsTrigger
                value="incoming"
                className="rounded-lg font-semibold text-xs text-slate-400 data-[state=active]:bg-violet-600 data-[state=active]:text-white data-[state=active]:shadow-inner"
              >
                Recibidas ({requests.incoming.length})
              </TabsTrigger>
              <TabsTrigger
                value="outgoing"
                className="rounded-lg font-semibold text-xs text-slate-400 data-[state=active]:bg-violet-600 data-[state=active]:text-white data-[state=active]:shadow-inner"
              >
                Enviadas ({requests.outgoing.length})
              </TabsTrigger>
            </TabsList>

            {/* Recibidas Content */}
            <TabsContent value="incoming" className="flex-1 mt-3 focus-visible:outline-none">
              {isLoadingRequests ? (
                <div className="flex justify-center p-8">
                  <Loader2 className="h-6 w-6 text-violet-500 animate-spin" />
                </div>
              ) : requests.incoming.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center bg-slate-900/30 rounded-2xl border border-slate-850 p-6">
                  <Heart className="h-8 w-8 text-slate-650 mb-3 fill-slate-850" />
                  <p className="text-sm font-semibold text-slate-350">Sin solicitudes pendientes</p>
                  <p className="text-xs text-slate-500 mt-1 max-w-xs">
                    Cuando tu pareja te envíe una solicitud de conexión, aparecerá aquí.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {requests.incoming.map((req) => (
                    <Card key={req.id} className="bg-slate-900 border-slate-800">
                      <CardContent className="flex items-center justify-between p-3.5">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar className="h-10 w-10 border border-slate-700">
                            <AvatarImage src={req.sender?.avatar_url || ''} className="object-cover" />
                            <AvatarFallback className="bg-violet-900 text-violet-200 font-bold">
                              {req.sender?.nickname.replace('@', '').slice(0, 2).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="font-semibold text-sm text-white truncate">{req.sender?.nickname}</p>
                            <p className="text-xs text-slate-400 truncate mt-0.5">{req.sender?.status_message || 'Sin estado'}</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            onClick={() => handleRequestMutation.mutate({ requestId: req.id, action: 'accepted' })}
                            disabled={handleRequestMutation.isPending}
                            className="bg-violet-600 hover:bg-violet-700 h-8 rounded-lg px-3 py-1 font-semibold text-xs text-white"
                          >
                            Aceptar
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => handleRequestMutation.mutate({ requestId: req.id, action: 'rejected' })}
                            disabled={handleRequestMutation.isPending}
                            className="bg-rose-950/30 hover:bg-rose-900/40 border border-rose-500/20 text-rose-400 h-8 rounded-lg px-2.5 py-1 font-semibold text-xs"
                          >
                            <UserX className="h-4 w-4" />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </TabsContent>

            {/* Enviadas Content */}
            <TabsContent value="outgoing" className="flex-1 mt-3 focus-visible:outline-none">
              {isLoadingRequests ? (
                <div className="flex justify-center p-8">
                  <Loader2 className="h-6 w-6 text-violet-500 animate-spin" />
                </div>
              ) : requests.outgoing.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center bg-slate-900/30 rounded-2xl border border-slate-850 p-6">
                  <Send className="h-8 w-8 text-slate-650 mb-3" />
                  <p className="text-sm font-semibold text-slate-350">No has enviado solicitudes</p>
                  <p className="text-xs text-slate-500 mt-1 max-w-xs">
                    Busca a tu pareja arriba para enviarle una invitación de conexión privada.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {requests.outgoing.map((req) => (
                    <Card key={req.id} className="bg-slate-900 border-slate-800">
                      <CardContent className="flex items-center justify-between p-3.5">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar className="h-10 w-10 border border-slate-700">
                            <AvatarImage src={req.receiver?.avatar_url || ''} className="object-cover" />
                            <AvatarFallback className="bg-violet-900 text-violet-200 font-bold">
                              {req.receiver?.nickname.replace('@', '').slice(0, 2).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="font-semibold text-sm text-white truncate">{req.receiver?.nickname}</p>
                            <p className="text-xs text-slate-400 truncate mt-0.5">{req.receiver?.status_message || 'Sin estado'}</p>
                          </div>
                        </div>

                        <Badge className="bg-slate-800 text-slate-400 border border-slate-700/80 gap-1 rounded-full px-2.5 py-1">
                          <Clock className="h-3 w-3" />
                          Pendiente
                        </Badge>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </MobileLayout>
  )
}
