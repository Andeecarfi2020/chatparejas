'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/providers/AuthProvider'
import { createClient } from '@/lib/supabase/client'
import MobileLayout from '@/components/MobileLayout'
import { Heart, User, Camera, Loader2, LogOut, Check, Edit2, ShieldAlert } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'

export default function ProfilePage() {
  const { user, profile, refreshProfile, signOut } = useAuth()
  const router = useRouter()
  const supabase = createClient()

  const [nickname, setNickname] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (profile) {
      setNickname(profile.nickname.replace(/^@/, ''))
      setStatusMessage(profile.status_message || '')
    }
  }, [profile])

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !user) return

    if (file.size > 2 * 1024 * 1024) {
      toast.error('La imagen de avatar debe pesar menos de 2MB.')
      return
    }

    setUploading(true)
    const toastId = toast.loading('Subiendo nuevo avatar...')

    try {
      const fileExt = file.name.split('.').pop()
      const filePath = `${user.id}/avatar-${Date.now()}.${fileExt}`

      // Upload file to Supabase storage
      const { error: uploadError } = await supabase.storage
        .from('avatars')
        .upload(filePath, file, { cacheControl: '3600', upsert: true })

      if (uploadError) throw uploadError

      // Get public URL
      const { data: urlData } = supabase.storage
        .from('avatars')
        .getPublicUrl(filePath)

      const avatarUrl = urlData.publicUrl

      // Update database profile
      const { error: updateError } = await supabase
        .from('profiles')
        .update({ avatar_url: avatarUrl })
        .eq('id', user.id)

      if (updateError) throw updateError

      await refreshProfile()
      toast.success('¡Avatar actualizado con éxito! 📷', { id: toastId })
    } catch (err: any) {
      toast.error(err.message || 'Error al subir el avatar.', { id: toastId })
    } finally {
      setUploading(false)
    }
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user) return

    const cleanNickname = '@' + nickname.trim().replace(/^@/, '').toLowerCase().replace(/[^a-z0-9_]/g, '')
    if (cleanNickname.length < 3) {
      toast.error('El nickname debe tener al menos 2 caracteres válidos.')
      return
    }

    setSaving(true)
    try {
      // Check if nickname changed and is already taken
      if (profile && cleanNickname !== profile.nickname) {
        const { data: existingUser } = await supabase
          .from('profiles')
          .select('id')
          .eq('nickname', cleanNickname)
          .maybeSingle()

        if (existingUser) {
          throw new Error('Este nickname ya está en uso. Elige otro.')
        }
      }

      // Update profile values
      const { error } = await supabase
        .from('profiles')
        .update({
          nickname: cleanNickname,
          status_message: statusMessage.trim() || '¡Hola! Estoy usando SoulChat 💖',
        })
        .eq('id', user.id)

      if (error) throw error

      await refreshProfile()
      toast.success('¡Perfil actualizado correctamente!')
    } catch (err: any) {
      toast.error(err.message || 'Error al guardar los cambios.')
    } finally {
      setSaving(false)
    }
  }

  const handleLogout = async () => {
    const toastId = toast.loading('Cerrando sesión...')
    try {
      await signOut()
      toast.success('Sesión cerrada con éxito.', { id: toastId })
      router.push('/login')
    } catch (err: any) {
      toast.error('Error al cerrar sesión.', { id: toastId })
    }
  }

  if (!profile) return null

  return (
    <MobileLayout showNavbar={true} title="Perfil">
      <div className="flex-1 p-6 space-y-8 select-none overflow-y-auto pb-8">
        
        {/* Profile Card Header */}
        <div className="flex flex-col items-center space-y-4">
          <div className="relative group">
            <div className="w-24 h-24 rounded-full overflow-hidden border-2 border-slate-700 bg-slate-800 flex items-center justify-center relative shadow-lg">
              <Avatar className="w-full h-full">
                <AvatarImage src={profile.avatar_url || ''} className="object-cover" />
                <AvatarFallback className="bg-violet-900 text-violet-200 font-extrabold text-2xl">
                  {profile.nickname.replace('@', '').slice(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              
              {uploading && (
                <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                  <Loader2 className="h-6 w-6 text-violet-400 animate-spin" />
                </div>
              )}
            </div>
            
            <label
              htmlFor="profile-avatar-upload"
              className="absolute bottom-0 right-0 bg-violet-600 hover:bg-violet-750 text-white rounded-full p-2 border-2 border-slate-900 shadow cursor-pointer transition-colors"
            >
              <Camera className="h-4 w-4" />
            </label>
            <input
              id="profile-avatar-upload"
              type="file"
              accept="image/*"
              disabled={uploading}
              onChange={handleAvatarUpload}
              className="hidden"
            />
          </div>

          <div className="text-center">
            <h2 className="text-xl font-bold text-white">{profile.nickname}</h2>
            <p className="text-xs text-slate-400 mt-1">{profile.email}</p>
          </div>
        </div>

        {/* Profile Form */}
        <form onSubmit={handleSaveProfile} className="space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor="nickname" className="text-xs font-semibold text-slate-300">
              Nickname único
            </Label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-slate-500 font-semibold select-none">
                @
              </span>
              <Input
                id="nickname"
                type="text"
                placeholder="alex"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                className="bg-slate-900/50 border-slate-800 pl-8 focus-visible:ring-violet-500 text-sm h-11"
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="statusMessage" className="text-xs font-semibold text-slate-300">
              Estado personalizado
            </Label>
            <div className="relative">
              <Input
                id="statusMessage"
                type="text"
                placeholder="☕ Tomando café / 💖 En el cine"
                value={statusMessage}
                onChange={(e) => setStatusMessage(e.target.value)}
                className="bg-slate-900/50 border-slate-800 focus-visible:ring-violet-500 text-sm h-11"
              />
            </div>
          </div>

          <Button
            type="submit"
            disabled={saving}
            className="w-full bg-violet-600 hover:bg-violet-750 text-white font-semibold h-11 rounded-xl transition-all duration-300 shadow-md shadow-violet-900/25 active:scale-[0.98]"
          >
            {saving ? (
              <Loader2 className="h-5 w-5 animate-spin mx-auto" />
            ) : (
              'Guardar cambios'
            )}
          </Button>
        </form>

        {/* Danger Area / Logout */}
        <div className="pt-6 border-t border-slate-850 space-y-4">
          <Button
            onClick={handleLogout}
            variant="destructive"
            className="w-full bg-rose-950/20 hover:bg-rose-900/30 border border-rose-500/20 text-rose-400 font-semibold h-11 rounded-xl transition-all duration-300 flex items-center justify-center gap-2"
          >
            <LogOut className="h-4 w-4" />
            Cerrar Sesión
          </Button>
        </div>

        {/* Registration Info Footer */}
        <div className="text-center text-[10px] text-slate-500 select-none pt-4">
          Miembro de SoulChat desde el{' '}
          {new Date(profile.created_at).toLocaleDateString('es-ES', {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
          })}
        </div>

      </div>
    </MobileLayout>
  )
}
