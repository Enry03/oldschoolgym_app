import { LazyMotion, MotionConfig } from 'motion/react'
import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Toaster } from 'sonner'
import { Spinner } from './components/ui'
import { AuthProvider, useAuth } from './context/AuthContext'
import { ClientLayout, RequireAuth, StaffLayout } from './layouts/Layouts'
import { ForgotPassword, Login, Register, UpdatePassword } from './pages/public/Auth'
import Landing from './pages/public/Landing'
import { UpdateBanner } from './components/UpdateBanner'
import { CookieBanner, CookiePolicy, Privacy, Rules } from './pages/public/Legal'

const ClientHome = lazy(() => import('./pages/client/Home'))
const ClientCalendar = lazy(() => import('./pages/client/Calendar'))
const Training = lazy(() => import('./pages/client/Training'))
const MembershipPage = lazy(() => import('./pages/client/Membership'))
const QrPass = lazy(() => import('./pages/client/QrPass'))
const Enter = lazy(() => import('./pages/client/Enter'))
const Kiosk = lazy(() => import('./pages/kiosk/Kiosk'))
const Tablets = lazy(() => import('./pages/staff/Tablets'))
const Profile = lazy(() => import('./pages/client/Profile'))
const PrintPlan = lazy(() => import('./pages/PrintPlan'))
const Social = {
  Notifications: lazy(() => import('./pages/client/Social').then((m) => ({ default: m.NotificationsPage }))),
  News: lazy(() => import('./pages/client/Social').then((m) => ({ default: m.NewsPage }))),
  Messages: lazy(() => import('./pages/client/Social').then((m) => ({ default: m.MessagesPage }))),
  Invite: lazy(() => import('./pages/client/Social').then((m) => ({ default: m.InvitePage }))),
  Personal: lazy(() => import('./pages/client/Social').then((m) => ({ default: m.PersonalPage }))),
}
const StaffDashboard = lazy(() => import('./pages/staff/Dashboard'))
const Clients = lazy(() => import('./pages/staff/Clients'))
const ClientDetail = lazy(() => import('./pages/staff/ClientDetail'))
const StaffCalendar = lazy(() => import('./pages/staff/StaffCalendar'))
const Checkin = lazy(() => import('./pages/staff/Checkin'))
const Workouts = lazy(() => import('./pages/staff/Workouts'))
const admin = (k: string) => lazy(() => import('./pages/staff/Admin').then((m) => ({ default: (m as unknown as Record<string, React.ComponentType>)[k] })))
const More = admin('More')
const Comms = admin('Comms')
const StatsPage = admin('StatsPage')
const LeadsPage = admin('LeadsPage')
const PricingPage = admin('PricingPage')
const ShopPage = admin('ShopPage')
const ExportPage = admin('ExportPage')
const SettingsPage = admin('SettingsPage')
const AuditPage = admin('AuditPage')

// pagine che il menu mostra solo ad admin o reception: aperte da link diretto rimandano alla dashboard
// (le regole del database bloccano comunque le modifiche, ma la pagina direbbe "salvato" senza salvare)
function Only({ admin, children }: { admin?: boolean; children: React.ReactNode }) {
  const { isAdmin, isFront } = useAuth()
  return (admin ? isAdmin : isFront) ? children : <Navigate to="/staff" replace />
}

const loadMotion = () => import('./lib/motion-features').then((r) => r.default)

export default function App() {
  return (
    <AuthProvider>
      <MotionConfig reducedMotion="user">
      <LazyMotion features={loadMotion}>
      <BrowserRouter>
        <Suspense fallback={<Spinner />}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/accedi" element={<Login />} />
            <Route path="/registrati" element={<Register />} />
            <Route path="/password-dimenticata" element={<ForgotPassword />} />
            <Route path="/nuova-password" element={<UpdatePassword />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/cookie" element={<CookiePolicy />} />
            <Route path="/regolamento" element={<Rules />} />
            <Route path="/kiosk" element={<Kiosk />} />

            <Route element={<RequireAuth />}>
              <Route path="/stampa/scheda/:id" element={<PrintPlan />} />
              <Route path="/app" element={<ClientLayout />}>
                <Route index element={<ClientHome />} />
                <Route path="calendario" element={<ClientCalendar />} />
                <Route path="allenamento" element={<Training />} />
                <Route path="schede" element={<Navigate to="/app/allenamento" replace />} />
                <Route path="abbonamento" element={<MembershipPage />} />
                <Route path="entra" element={<Enter />} />
                <Route path="qr" element={<QrPass />} />
                <Route path="profilo" element={<Profile />} />
                <Route path="notifiche" element={<Social.Notifications />} />
                <Route path="news" element={<Social.News />} />
                <Route path="messaggi" element={<Social.Messages />} />
                <Route path="invita" element={<Social.Invite />} />
                <Route path="personal" element={<Social.Personal />} />
              </Route>
            </Route>

            <Route element={<RequireAuth staff />}>
              <Route path="/staff" element={<StaffLayout />}>
                <Route index element={<StaffDashboard />} />
                <Route path="clienti" element={<Clients />} />
                <Route path="clienti/:id" element={<ClientDetail />} />
                {/* i clienti a mano ora stanno nella lista Clienti (senza app) */}
                <Route path="clienti-a-mano/*" element={<Navigate to="/staff/clienti" replace />} />
                <Route path="calendario" element={<StaffCalendar />} />
                <Route path="checkin" element={<Checkin />} />
                <Route path="tablet" element={<Only admin><Tablets /></Only>} />
                <Route path="schede" element={<Workouts />} />
                <Route path="altro" element={<More />} />
                <Route path="comunicazioni" element={<Only><Comms /></Only>} />
                <Route path="statistiche" element={<Only><StatsPage /></Only>} />
                <Route path="lead" element={<Only><LeadsPage /></Only>} />
                <Route path="listino" element={<Only admin><PricingPage /></Only>} />
                <Route path="shop" element={<Only><ShopPage /></Only>} />
                <Route path="export" element={<Only><ExportPage /></Only>} />
                <Route path="impostazioni" element={<Only admin><SettingsPage /></Only>} />
                <Route path="registro" element={<Only admin><AuditPage /></Only>} />
                <Route path="messaggi" element={<Social.Messages />} />
                <Route path="notifiche" element={<Social.Notifications />} />
              </Route>
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
        <CookieBanner />
        <UpdateBanner />
        <Toaster
          position="top-center"
          toastOptions={{
            style: { background: 'rgba(30,33,38,0.92)', backdropFilter: 'blur(20px)', color: '#FCF8ED', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '18px' },
          }}
        />
      </BrowserRouter>
      </LazyMotion>
      </MotionConfig>
    </AuthProvider>
  )
}
