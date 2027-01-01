/** The pictures on the tiles that start a simulated vehicle or install a firmware, on a 64 x 64 grid, in the text's color: what is second to the shape is half of it. */
const rotors = [[15, 17], [49, 17], [15, 47], [49, 47]] as const
const Rotor = ({ x, y }: { x: number; y: number }) => <><circle cx={x} cy={y} r="8.5" fill="none" stroke="currentColor" strokeWidth="2.5" /><circle cx={x} cy={y} r="2.6" /></>

/** A plane from above, as its model on the map (plane.glb). */
export const planePicture = <path d="M30.6 11.3h2.8c1.3 0 2 5 2 9.6v2.5h24.1c1.7 0 2.5 3.5 2.5 10.2l-27.3 2.6-1.1 9.2 7 1.6c1.5.4 2.3 2.4 2.3 5.7H21.1c0-3.3.8-5.3 2.3-5.7l7-1.6-1.1-9.2L2 33.6c0-6.7.8-10.2 2.5-10.2h24.1v-2.5c0-4.6.7-9.6 2-9.6z" />

const arms = [[17, 17], [47, 17], [17, 47], [47, 47]] as const
/** A copter from above, with the quadplane's rotors at the ends of its arms. */
export const copterPicture = (
  <>
    {arms.map(([x, y]) => <g key={`${x}${y}`}><line x1="32" y1="32" x2={x} y2={y} stroke="currentColor" opacity=".5" strokeWidth="3" /><Rotor x={x} y={y} /></g>)}
    <rect x="27" y="27" width="10" height="10" rx="2" />
  </>
)

/** A plane from above, with a boom under each wing and a rotor at each end of it. */
export const quadPlanePicture = (
  <>
    <path opacity=".5" d="M13.7 19h2.6v26h-2.6zM47.7 19h2.6v26h-2.6z" />
    {rotors.map(([x, y]) => <Rotor key={`${x}${y}`} x={x} y={y} />)}
    <path d="M32 4c2.3 0 3.6 3.4 3.6 7.5V26L61 29.5v5L35.6 36l-1.4 15.5 6.8 3.6V59l-9-1.6L23 59v-3.9l6.8-3.6L28.4 36 3 34.5v-5L28.4 26V11.5C28.4 7.4 29.7 4 32 4z" />
  </>
)
/** A submarine from its side: periscope, tower, three portholes and the propeller. */
export const subPicture = (
  <>
    <path d="M24 14h7v2.8h-4.2V20H33a3 3 0 0 1 2.9 2.2L37.5 28h-19l1.6-5.8A3 3 0 0 1 23 20h1z" />
    <path fillRule="evenodd" d="M16 27h22c8 0 13 3.2 17 7.5v7C51 45.8 46 49 38 49H16C8.8 49 4 44.3 4 38s4.8-11 12-11zM16 34.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4zM27 34.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4zM38 34.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4z" />
    <path opacity=".5" d="M57 28.5c2.6 0 4 3.2 4 6.5 0 1.2-.6 2-1.6 2.5v1c1 .5 1.6 1.3 1.6 2.5 0 3.3-1.4 6.5-4 6.5z" />
  </>
)
const tires = [[8, 7], [47, 7], [8, 37], [47, 37]] as const
/** A rover from above, as its model on the map (rover.glb): off-road tires, the hood with its louvers, and the roof in the glass. */
export const roverPicture = (
  <>
    <path opacity=".5" d="M15 14h6v5h-6zM43 14h6v5h-6zM15 45h6v5h-6zM43 45h6v5h-6z" />
    {tires.map(([x, y]) => <path key={`${x}${y}`} d={`M${x + 1.5} ${y}h6l1.5 1.5v3h-1v1.5h1v3h-1v1.5h1v3h-1v1.5h1v3l-1.5 1.5h-6l-1.5-1.5v-3h1v-1.5h-1v-3h1v-1.5h-1v-3h1v-1.5h-1v-3z`} />)}
    <path fillRule="evenodd" d="M24.5 4h15L44 8.5v47L39.5 60h-15L20 55.5v-47zM25 22l-2 3v15l2.5 7h13l2.5-7V25l-2-3zM26 9.5v1.6h12V9.5zM26 13v1.6h12V13zM26 16.5v1.6h12v-1.6z" />
    <path opacity=".5" fillRule="evenodd" d="M25 22h14l2 3v15l-2.5 7h-13L23 40V25zM27 26l-1 1v13l1 1h10l1-1V27l-1-1z" /><path d="M27 26h10l1 1v13l-1 1H27l-1-1V27z" />
  </>
)
/** A helicopter from its side: the cabin with its window, the tail with its rotor, and the skids. */
export const heliPicture = (
  <>
    <path opacity=".5" d="M3 12h48M62.5 26a5 5 0 1 1-10 0a5 5 0 1 1 10 0z" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    <path fillRule="evenodd" d="M25.5 12H29v7.5h3c5 0 8.5 2.5 10.5 6.5L54 27.5 56 18h4l-1 14.5L43 36c-2 6-7 9.5-14 9.5H17C9.5 45.5 5 41.5 5 35c0-9 8-15.3 20.5-15.5zM10 34h11.5v-9.3C15 25.3 10.800 28.800 10 34z" />
    <path d="M17 45l-2.5 8M33 45l2.5 8M5 50c1 2.2 2.5 3 5 3h34" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
  </>
)
const hull = 'M17.5 3c3.4 5 4.8 11 4.8 18v18.48l-9.6-2.56V21c0-7 1.4-13 4.8-18zM12.8 49.45l9.2 2.45c-.6 3.6-2.2 6.7-4.5 9.1-2.4-2.5-4.1-6.6-4.7-11.55z'
/** A boat from above, as its model on the map (boat.glb): two hulls, the deck between them, and the arch over them with its motor. */
export const boatPicture = (
  <>
    <path d={hull} /><path d={hull} transform="matrix(-1 0 0 1 64 0)" />
    <path opacity=".5" d="M24.3 16h15.4v14H24.3z" />
    <path d="M13 39l15 4h1.5v-5.5a2.5 2.5 0 0 1 5 0V43H36l15-4v8.5l-15 4h-2.8V60h-2.4v-8.5H28l-15-4z" />
  </>
)
