'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Heart, User, Mail, Lock, Camera, Loader2 } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import Image from 'next/image'

export default function RegisterPage() {
  const [nickname, setNickname] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const router = useRouter()
  const supabase = createClient()

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      if (file.size > 2 * 1024 * 1024) {
        toast.error('La imagen de avatar debe pesar menos de 2MB.')
        return
      }
      setAvatarFile(file)
      setAvatarPreview(URL.createObjectURL(file))
    }
  }

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault()

    // Validadciones básicas
    if (!nickname || !email || !password || !confirmPassword) {
      toast.error('Por favor, completa todos los campos.')
      return
    }

    if (password !== confirmPassword) {
      toast.error('Las contraseñas no coinciden.')
      return
    }

    if (password.length < 6) {
      toast.error('La contraseña debe tener al menos 6 caracteres.')
      return
    }

    // Limpiar el nickname para que tenga el formato @nickname
    const cleanNickname = '@' + nickname.trim().replace(/^@/, '').toLowerCase().replace(/[^a-z0-9_]/g, '')
    if (cleanNickname.length < 3) {
      toast.error('El nickname debe tener al menos 2 caracteres válidos.')
      return
    }

    setLoading(true)
    try {
      // 1. Verificar si el nickname ya existe
      const { data: existingUser } = await supabase
        .from('profiles')
        .select('nickname')
        .eq('nickname', cleanNickname)
        .maybeSingle()

      if (existingUser) {
        throw new Error('Este nickname ya está registrado. Elige otro.')
      }

      // 2. Registrar usuario en Supabase Auth
      const { data: authData, error: signUpError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            nickname: cleanNickname,
          },
        },
      })

      if (signUpError) throw signUpError

      const userId = authData.user?.id
      if (!userId) throw new Error('Error al registrar usuario.')

      let avatarUrl = null

      // 3. Subir avatar si existe
      if (avatarFile) {
        // Subir al bucket 'avatars'
        const fileExt = avatarFile.name.split('.').pop()
        const filePath = `${userId}/avatar-${Date.now()}.${fileExt}`

        const { error: uploadError } = await supabase.storage
          .from('avatars')
          .upload(filePath, avatarFile, { cacheControl: '3600', upsert: true })

        if (uploadError) {
          console.error('Error uploading avatar, using default:', uploadError)
        } else {
          // Obtener url pública
          const { data: urlData } = supabase.storage
            .from('avatars')
            .getPublicUrl(filePath)
          
          avatarUrl = urlData.publicUrl

          // Actualizar el perfil recién creado en la base de datos con la URL del avatar
          const { error: updateProfileError } = await supabase
            .from('profiles')
            .update({ avatar_url: avatarUrl })
            .eq('id', userId)

          if (updateProfileError) {
            console.error('Error updating avatar in profile:', updateProfileError)
          }
        }
      }

      toast.success('¡Registro exitoso! Iniciando sesión...')
      
      // Auto login
      await supabase.auth.signInWithPassword({
        email,
        password,
      })

      router.push('/chats')
    } catch (err: any) {
      toast.error(err.message || 'Ocurrió un error en el registro.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen w-full bg-[#090D16] flex justify-center items-center py-0 sm:py-4">
      <div className="w-full max-w-md h-screen sm:h-[840px] bg-[#0F172A] sm:rounded-[36px] sm:border-[8px] sm:border-slate-800 shadow-2xl relative overflow-hidden flex flex-col justify-center px-8">
        
        {/* Ambient Glow */}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-72 h-72 bg-violet-600/20 rounded-full blur-[100px] pointer-events-none" />

        <div className="z-10 w-full max-w-sm mx-auto flex flex-col items-center py-6">
          <h1 className="text-3xl font-extrabold tracking-tight text-white text-center">
            Crear Cuenta
          </h1>
          <p className="text-xs text-slate-400 text-center mt-1 mb-6">
            Únete a SoulChat con tu pareja
          </p>

          <form onSubmit={handleRegister} className="w-full space-y-3.5">
            {/* Avatar upload */}
            <div className="flex flex-col items-center mb-2">
              <div className="relative group">
                <div className="w-20 h-20 rounded-full overflow-hidden border-2 border-slate-700 bg-slate-800 flex items-center justify-center relative">
                  {avatarPreview ? (
                    <Image 
                      src={avatarPreview} 
                      alt="Avatar preview" 
                      fill 
                      className="object-cover"
                    />
                  ) : (
                    <User className="h-10 w-10 text-slate-500" />
                  )}
                </div>
                <label 
                  htmlFor="avatar-upload" 
                  className="absolute bottom-0 right-0 bg-violet-600 hover:bg-violet-700 text-white rounded-full p-1.5 border border-slate-900 shadow cursor-pointer transition-colors"
                >
                  <Camera className="h-3.5 w-3.5" />
                </label>
                <input 
                  id="avatar-upload" 
                  type="file" 
                  accept="image/*" 
                  onChange={handleAvatarChange} 
                  className="hidden"
                />
              </div>
              <span className="text-[10px] text-slate-400 mt-2">Avatar (Opcional)</span>
            </div>

            {/* Nickname input */}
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
                  value={nickname.replace(/^@/, '')}
                  onChange={(e) => setNickname(e.target.value)}
                  className="bg-slate-900/50 border-slate-800 pl-8 focus-visible:ring-violet-500 text-sm h-10"
                  required
                />
              </div>
            </div>

            {/* Email input */}
            <div className="space-y-1.5">
              <Label htmlFor="email" className="text-xs font-semibold text-slate-300">
                Correo electrónico
              </Label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                <Input
                  id="email"
                  type="email"
                  placeholder="ejemplo@correo.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="bg-slate-900/50 border-slate-800 pl-10 focus-visible:ring-violet-500 text-sm h-10"
                  required
                />
              </div>
            </div>

            {/* Password input */}
            <div className="space-y-1.5">
              <Label htmlFor="password" className="text-xs font-semibold text-slate-300">
                Contraseña
              </Label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                <Input
                  id="password"
                  type="password"
                  placeholder="Mínimo 6 caracteres"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="bg-slate-900/50 border-slate-800 pl-10 focus-visible:ring-violet-500 text-sm h-10"
                  required
                />
              </div>
            </div>

            {/* Confirm Password input */}
            <div className="space-y-1.5">
              <Label htmlFor="confirmPassword" className="text-xs font-semibold text-slate-300">
                Confirmar contraseña
              </Label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                <Input
                  id="confirmPassword"
                  type="password"
                  placeholder="••••••••"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="bg-slate-900/50 border-slate-800 pl-10 focus-visible:ring-violet-500 text-sm h-10"
                  required
                />
              </div>
            </div>

            <Button
              type="submit"
              disabled={loading}
              className="w-full bg-violet-600 hover:bg-violet-700 text-white font-semibold h-10 rounded-xl transition-all duration-300 shadow-lg shadow-violet-900/20 active:scale-[0.98] mt-4"
            >
              {loading ? (
                <Loader2 className="h-5 w-5 animate-spin mx-auto" />
              ) : (
                'Registrarse'
              )}
            </Button>
          </form>

          <p className="text-xs text-slate-400 text-center mt-6">
            ¿Ya tienes una cuenta?{' '}
            <Link href="/login" className="text-violet-400 hover:text-violet-300 font-semibold transition-colors">
              Inicia sesión aquí
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
