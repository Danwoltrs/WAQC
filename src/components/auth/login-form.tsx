'use client'

import { calibrationReturnPath } from '@/lib/auth/route-access'
import { useState } from 'react'
import Image from 'next/image'
import { supabase } from '@/lib/supabase'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { AlertCircle } from 'lucide-react'

/**
 * A calibration page to go back to after sign-in: a cupping card
 * (`/?next=/calibrate/<code>`) or a calibration started from a trip visit. Nothing else.
 */
function calibrationReturn(): string | null {
  if (typeof window === 'undefined') return null
  const next = new URLSearchParams(window.location.search).get('next')
  return calibrationReturnPath(next)
}

export function LoginForm() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resetSent, setResetSent] = useState(false)
  const [resetHint, setResetHint] = useState(false)

  const handleForgotPassword = async () => {
    setError(null)
    if (!email.trim()) { setResetHint(true); return }
    setResetHint(false)
    if (resetSent) return
    // Never reveal whether the address has an account: success and unknown address look the same.
    await supabase.auth.resetPasswordForEmail(email.trim(), {
      // The callback exchanges the recovery code for a session, then follows `next`.
      redirectTo: `${window.location.origin}/auth/callback?next=/auth/reset-password`,
    })
    setResetSent(true)
    // Allow sending again after a short pause.
    setTimeout(() => setResetSent(false), 30000)
  }

  const handleEmailEnter = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && email && !showPassword) {
      setShowPassword(true)
    }
  }

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      })

      if (error) {
        setError(error.message)
        setLoading(false)
        return
      }
      const back = calibrationReturn()
      if (back) window.location.replace(back)
      // Otherwise onAuthStateChange fires SIGNED_IN and updates the UI
    } catch (err) {
      setError('An unexpected error occurred')
      setLoading(false)
    }
  }

  const handleMicrosoftLogin = async () => {
    // Prevent multiple simultaneous login attempts
    if (loading) {
      return
    }

    setLoading(true)
    setError(null)

    try {
      // Use Supabase's built-in Azure OAuth (much faster and more reliable)
      const back = calibrationReturn()
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'azure',
        options: {
          scopes: 'email profile openid',
          redirectTo: `${window.location.origin}/auth/callback${back ? `?next=${encodeURIComponent(back)}` : ''}`,
        },
      })

      if (error) {
        throw error
      }
      // User will be redirected to Microsoft login, then back via /auth/callback
    } catch (err: any) {
      console.error('Microsoft login error:', err)
      setError(err.message || 'An unexpected error occurred')
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4">
      <Card
        className="w-full max-w-sm shadow-lg border-0 bg-card"
      >
        <CardHeader className="space-y-3 text-center pb-4">
          <div className="mx-auto h-24 w-48 flex items-center justify-center mb-2">
            <Image
              src="/images/logos/wolthers-logo-off-white.svg"
              alt="Wolthers Coffee Logo"
              width={192}
              height={72}
              className="h-20 w-auto hidden dark:block"
            />
            <Image
              src="/images/logos/wolthers-logo-green.svg"
              alt="Wolthers Coffee Logo"
              width={192}
              height={72}
              className="h-20 w-auto dark:hidden"
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Sign in to access the quality control system
          </p>
        </CardHeader>
        <CardContent className="space-y-4 pt-0">
          {error && (
            <div className="flex items-center gap-2 p-3 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-md">
              <AlertCircle className="h-4 w-4" />
              {error}
            </div>
          )}

          <form onSubmit={handleEmailLogin} className="space-y-4">
            {!showPassword ? (
              <Input
                type="email"
                placeholder="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={handleEmailEnter}
                required
                className="h-10 bg-background placeholder:font-light"
              />
            ) : (
              <div className="space-y-3">
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-10 bg-background"
                  readOnly
                />
                <Input
                  type="password"
                  placeholder="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="h-10 bg-background placeholder:font-light"
                  autoFocus
                />
                <Button
                  type="submit"
                  className="w-full h-10 font-medium"
                  disabled={loading}
                >
                  {loading ? 'Signing in...' : 'Sign In'}
                </Button>
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  disabled={loading}
                  className="w-full text-center text-xs text-muted-foreground hover:text-foreground"
                >
                  {resetHint ? 'Enter your email first' : resetSent ? 'If that address has an account, a reset link is on its way.' : 'Forgot password?'}
                </button>
              </div>
            )}
          </form>

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-border"></div>
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="px-3 bg-card text-muted-foreground">
                OR
              </span>
            </div>
          </div>

          <Button
            variant="outline"
            onClick={handleMicrosoftLogin}
            disabled={loading}
            className="w-full h-10 font-medium"
          >
            <svg className="mr-2 h-4 w-4" viewBox="0 0 24 24">
              <path
                fill="#F25022"
                d="M11.4 24H0V12.6h11.4V24z"
              />
              <path
                fill="#00A4EF"
                d="M24 24H12.6V12.6H24V24z"
              />
              <path
                fill="#7FBA00"
                d="M11.4 11.4H0V0h11.4v11.4z"
              />
              <path
                fill="#FFB900"
                d="M24 11.4H12.6V0H24v11.4z"
              />
            </svg>
            Continue with Microsoft
          </Button>

          <p className="text-xs text-center text-muted-foreground">
            Don&apos;t have an account? Contact your administrator for access.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}