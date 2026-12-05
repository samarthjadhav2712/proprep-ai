import React from 'react'
import Logo from '../ui/Logo'
import ProfileInfoCard from '../Cards/ProfileInfoCard'

/** Top bar of the logged-in app. Fixed height (h-16) so the Drawer can sit right below it. */
const Navbar = () => {
  return (
    <header className="sticky top-0 z-40 h-16 w-full border-b border-slate-200 bg-white/85 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Logo to="/dashboard" />
        <ProfileInfoCard />
      </div>
    </header>
  )
}

export default Navbar
