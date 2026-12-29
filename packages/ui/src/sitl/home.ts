/** Where the simulator starts, once it was put somewhere on a map: until then it is at the place chosen in the list. */
import { create } from 'zustand'
import type { MenuEntry } from '../components/index.ts'
import { navigate } from '../shell/navigation.ts'
import { inBrowser } from '../stores/browser.ts'
import { useVehicles } from '../stores/vehicles.ts'

interface Place { lat: number; lng: number }
export const useSitlHome = create<{ home: Place | undefined }>(() => ({ home: undefined }))

/** For the menu of a map, while no vehicle is connected: the SITL screen, with home at that place. */
export const sitlHere = ({ lat, lng }: Place): MenuEntry[] => (inBrowser || useVehicles.getState().selected !== undefined ? [] : [{
  label: 'SITL here', onSelect: () => {
    useSitlHome.setState({ home: { lat, lng } })
    navigate('sitl')
  },
}])
