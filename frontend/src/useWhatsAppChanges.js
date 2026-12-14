
import { useEffect } from 'react'

export function useWhatsAppChanges(token, enabled, callback) {
  useEffect(() => {
    if (!enabled || !token) return
    let done = false
    let socket
    void import('socket.io-client').then(({ io }) => {
      if (done) return
      socket = io({ path:'/api/whatsapp/realtime',auth:{token} })
      socket.on('connect',callback)
      socket.on('whatsapp:cambio',callback)
    }).catch(() => {})
    return () => {
      done = true
      socket?.disconnect()
    }
  },[token,enabled,callback])
}
