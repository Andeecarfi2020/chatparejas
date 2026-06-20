'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Heart, Mail, Lock, Loader2 } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import Image from 'next/image'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const router = useRouter()
  const supabase = createClient()

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email || !password) {
      toast.error('Por favor, completa todos los campos.')
      return
    }

    setLoading(true)
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      })

      if (error) throw error

      toast.success('¡Bienvenido de vuelta!')
      router.push('/chats')
    } catch (err: any) {
      toast.error(err.message || 'Error al iniciar sesión. Verifica tus credenciales.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen w-full bg-[#090D16] flex justify-center items-center py-0 sm:py-4">
      <div className="w-full max-w-md h-screen sm:h-[840px] bg-[#0F172A] sm:rounded-[36px] sm:border-[8px] sm:border-slate-800 shadow-2xl relative overflow-hidden flex flex-col justify-center px-8">
        
        {/* Ambient Glow */}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-72 h-72 bg-violet-600/20 rounded-full blur-[100px] pointer-events-none" />

        <div className="z-10 w-full max-w-sm mx-auto flex flex-col items-center">
          {/* Logo container */}
          <div className="relative mb-6">
            <div className="w-20 h-20 rounded-2xl overflow-hidden border border-slate-700 shadow-inner flex items-center justify-center bg-slate-800/80">
              <Image 
                src="/logo.jpg" 
                alt="SoulChat Logo" 
                width={80} 
                height={80} 
                className="object-cover"
                priority
              />
            </div>
            <div className="absolute -bottom-2 -right-2 bg-violet-600 rounded-full p-1.5 border border-slate-900 shadow">
              <Heart className="h-3 w-3 text-white fill-white animate-pulse" />
            </div>
          </div>

          <h1 className="text-3xl font-extrabold tracking-tight text-white text-center">
            SoulChat
          </h1>
          <p className="text-sm text-slate-400 text-center mt-2 mb-8">
            Tu espacio seguro, juntos.
          </p>

          <form onSubmit={handleLogin} className="w-full space-y-4">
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
                  className="bg-slate-900/50 border-slate-800 pl-10 focus-visible:ring-violet-500 text-sm h-11"
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="password" className="text-xs font-semibold text-slate-300">
                Contraseña
              </Label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                <Input
                  id="password"
                  type="password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="bg-slate-900/50 border-slate-800 pl-10 focus-visible:ring-violet-500 text-sm h-11"
                  required
                />
              </div>
            </div>

            <Button
              type="submit"
              disabled={loading}
              className="w-full bg-violet-600 hover:bg-violet-700 text-white font-semibold h-11 rounded-xl transition-all duration-300 shadow-lg shadow-violet-900/20 active:scale-[0.98] mt-6"
            >
              {loading ? (
                <Loader2 className="h-5 w-5 animate-spin mx-auto" />
              ) : (
                'Iniciar Sesión'
              )}
            </Button>
          </form>

          <p className="text-xs text-slate-400 text-center mt-8">
            ¿No tienes una cuenta?{' '}
            <Link href="/register" className="text-violet-400 hover:text-violet-300 font-semibold transition-colors">
              Regístrate aquí
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
