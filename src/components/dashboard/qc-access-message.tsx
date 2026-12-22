'use client'

import { useEffect, useState } from 'react'
import { FlaskConical } from 'lucide-react'
import { useAuth } from '@/components/providers/auth-provider'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { supabase, type Database } from '@/lib/supabase'

/** Shown instead of the dashboard to a signed-in user who has no QC role. */
export function QCAccessMessage() {
  const { user, profile } = useAuth()
  const [accessRequest, setAccessRequest] = useState<Database['public']['Tables']['access_requests']['Row'] | null>(null)
  const [loading, setLoading] = useState(true)
  const isWolthersUser = user?.email?.endsWith('@wolthers.com')
  
  // Check for existing access request for Wolthers users
  useEffect(() => {
    if (isWolthersUser && user?.id) {
      checkAccessRequest()
    } else {
      setLoading(false)
    }
  }, [user?.id, isWolthersUser])
  
  const checkAccessRequest = async () => {
    if (!user?.id) return

    try {
      const { data } = await supabase
        .from('access_requests')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .single()

      if (data) {
        setAccessRequest(data as Database['public']['Tables']['access_requests']['Row'])
      }
    } catch (error) {
      console.log('No access request found or error:', error)
    } finally {
      setLoading(false)
    }
  }
  
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    )
  }
  
  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-6">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center space-y-2">
          <CardTitle className="flex items-center justify-center gap-2">
            <FlaskConical className="h-6 w-6 lab-icon" />
            {isWolthersUser ? 'Access Request Submitted' : 'QC Access Required'}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="text-center space-y-2">
            <p className="text-sm text-muted-foreground">
              Welcome, {profile?.full_name || user?.email}
            </p>
            {isWolthersUser ? (
              <div className="space-y-3">
                <p className="text-sm">
                  Your access request has been automatically submitted.
                </p>
                {accessRequest && accessRequest.status && accessRequest.created_at && (
                  <div className="bg-blue-50 dark:bg-blue-950 p-3 rounded-lg">
                    <p className="text-sm font-medium text-blue-800 dark:text-blue-200">
                      Status: {accessRequest.status.charAt(0).toUpperCase() + accessRequest.status.slice(1)}
                    </p>
                    <p className="text-xs text-blue-700 dark:text-blue-300 mt-1">
                      Submitted: {new Date(accessRequest.created_at).toLocaleDateString()}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm">
                Your account exists in our system, but QC access hasn&apos;t been enabled yet.
              </p>
            )}
          </div>
          
          <div className="bg-muted/50 p-4 rounded-lg space-y-2">
            {isWolthersUser ? (
              <div>
                <h4 className="font-medium text-sm">What happens next:</h4>
                <ul className="text-xs text-muted-foreground space-y-1">
                  <li>• Anderson will review your request</li>
                  <li>• You&apos;ll receive an email when approved</li>
                  <li>• Your role and lab assignment will be configured</li>
                </ul>
              </div>
            ) : (
              <div>
                <h4 className="font-medium text-sm">To get QC access:</h4>
                <ul className="text-xs text-muted-foreground space-y-1">
                  <li>• Contact your system administrator</li>
                  <li>• Request QC role assignment</li>
                  <li>• Specify which laboratory you&apos;ll be working with</li>
                </ul>
              </div>
            )}
          </div>
          
          <div className="text-center">
            <p className="text-xs text-muted-foreground">
              Contact: {isWolthersUser ? 'anderson@wolthers.com' : 'admin@wolthers.com'} for assistance
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
