/**
 * What of MapLibre's own the map reaches into, past what it documents: each typed as far as it is used here, as maplibre-gl
 * 6.22 has it. Any release may rename or change one: maplibre-internals.test.ts finds each in the installed bundle, so that an
 * upgrade that takes one away fails there and not in the map.
 */
import type { Map as GlMap } from 'maplibre-gl'

/** A depth range, in MapLibre's own units: maplibre-gl 6.22 NearFarZ. */
export interface NearFarZ { nearZ: number; farZ: number }
/** The camera's state as far as its depth range: maplibre-gl 6.22 CameraViewState.nearFarZOverride, drawn in place of the projection's own; null for that one. */
export interface CameraView { readonly nearFarZOverride?: NearFarZ | null }
/** maplibre-gl 6.22 Camera, as far as camera.ts and sky.ts use it. */
export interface GlCamera {
  /** the camera as it is drawn: `farZ` is where the map stops drawing the ground, which the air is whole at (fog.ts) */
  readonly projectedCamera?: { readonly farZ?: number }
  /** a change of its state, made as MapLibre's own setters make one: the depth range it draws (camera.ts depthRange) */
  applyStateChange?(change: (view: CameraView) => CameraView): void
}
/** The map's camera: maplibre-gl 6.22 Map._camera. sky.ts reads where it stops drawing, and camera.ts sets the depth range it draws. */
export const glCameraOf = (map: GlMap): GlCamera | undefined => (map as unknown as { _camera?: GlCamera })._camera

/**
 * The camera as it is drawn, maplibre-gl 6.22 ProjectedCamera, as far as camera.ts reads it: which projection it is of, its
 * zoom, how far it is from the middle of its view, in pixels, and the world's width in those. A globe's has the flat map's in it,
 * which it is drawn with once it is no more round (`globeness` 0).
 */
export interface Projected { readonly projection?: string; readonly globeness?: number; readonly mercator?: Projected; readonly zoom: number; readonly cameraToCenterDistance: number; readonly worldSize: number }
/**
 * The tiles the ground is drawn in: maplibre-gl 6.22 TerrainTileManager. `update` chooses them for a camera, by MapLibre's own
 * rule, after it has had the manager of the heights' tiles, `tileManager`, choose its own for the same camera.
 */
export interface GroundTiles {
  update?(camera: Projected, world: unknown, terrain: unknown): boolean
  /** those of the latest frame */
  getRenderableTiles?(): DrawnTile[]
  tileManager?: { update?(camera: Projected, world: unknown, terrain: unknown): unknown }
}
/** The tiles a map's ground is drawn in (6.22 Map.terrain.tileManager); none on a flat map. camera.ts has them chosen for a camera of its own (holdGround). */
export const groundTilesOf = (map: GlMap): GroundTiles | undefined =>
  (map as unknown as { terrain?: { tileManager?: GroundTiles } | null }).terrain?.tileManager

/** A tile's name: maplibre-gl 6.22 OverscaledTileID. `key` among a source's tiles, its zoom, and the name of the coarser one over it. */
export interface TileId { key: string; canonical: { z: number }; scaledTo(z: number): TileId }
/** maplibre-gl 6.22 new OverscaledTileID(overscaledZ, wrap, z, x, y) */
export type TileIdClass = new (overscaledZ: number, wrap: number, z: number, x: number, y: number) => TileId
/** The class of MapLibre's tile names, which it does not export, from one it made (6.22 OverscaledTileID): around.ts names the tiles round the camera with it. */
export const tileIdClassOf = (id: TileId): TileIdClass => id.constructor as TileIdClass
/** maplibre-gl 6.22 Source, as far as around.ts reads it: its kind, the zooms it has tiles of, their size, and whether it has a tile, which some say. */
export interface TileSource { type?: string; minzoom?: number; maxzoom?: number; tileSize?: number; hasTile?: (id: TileId) => boolean }
/** maplibre-gl 6.22 TileManager, which loads and keeps one source's tiles, as far as around.ts uses it. */
export interface TileManager {
  /** given the tiles in view, keeps them loaded and those that stand in for them; called on the manager as it updates. around.ts adds those round the camera */
  _updateRetainedTiles?: (ideal: TileId[], zoom: number) => unknown
  /** the source it loads */
  _source?: TileSource
  /** a layer draws its tiles */
  used?: boolean
  /** the terrain is made of its tiles */
  usedForTerrain?: boolean
  /** its tiles in view, and those kept for when the view comes back, at most `max`: maplibre-gl 6.22 InViewTiles and TileCache. nerds.ts counts them */
  _inViewTiles?: { getAllTiles?(): DrawnTile[] }
  _outOfViewCache?: { max?: number; data?: Record<string, { value: DrawnTile }[]> }
}
/** maplibre-gl 6.22 Tile, as far as nerds.ts reads it: how far it has come, and its pictures on the graphics card. `rttObjects`: a ground tile's, made of what lies on it. */
export interface DrawnTile { state?: string; tileID: TileId; texture?: { size?: readonly [number, number] } | null; demTexture?: { size?: readonly [number, number] } | null; rttObjects?: unknown[] }
/** The map as it draws a frame, maplibre-gl 6.22 Map._render, and what makes the ground's pictures, Painter.renderToTexture: Stats for nerds times them (nerds.ts). */
export interface Drawing { _render?: (stamp: number) => unknown; painter?: { renderToTexture?: { rttSize?: number } | null } }
export const drawingOf = (map: GlMap): Drawing | undefined => map as unknown as Drawing
/** Each source's tile manager, by the source's id: maplibre-gl 6.22 Map.style.tileManagers, none before the style is there. camera.ts and around.ts go through the sources by it. */
export const tileManagersOf = (map: GlMap): Record<string, TileManager> | undefined =>
  (map as unknown as { style?: { tileManagers?: Record<string, TileManager> } }).style?.tileManagers

/**
 * How deep the ground is at each of the screen's pixels, packed into a color (6.22 terrain_depth.fragment.glsl): maplibre-gl 6.22
 * Map.terrain._fboDepthTexture, drawn before the layers are. None on a flat map. clouds.ts finds with it where hills go through them.
 */
export const groundDepthOf = (map: GlMap): WebGLTexture | undefined =>
  (map as unknown as { terrain?: { _fboDepthTexture?: { texture?: WebGLTexture } | null } | null }).terrain?._fboDepthTexture?.texture

/**
 * How fine a source's tiles are, by how far they are: maplibre-gl 6.22 CalculateTileZoomFunction. The zoom asked for at the
 * middle of the view, a tile's distance along the ground and up, the middle's from the camera, and the angle of view.
 */
export type TileZoom = (centerZoom: number, toTile2d: number, toTileUp: number, toCenter3d: number, fov: number) => number
/** maplibre-gl 6.22 Source.calculateTileZoom: given by Map.setSourceTileLodParams, and read by its tile manager each time it covers the view. */
export interface TiledSource { calculateTileZoom?: TileZoom }
/** A source with its rule for how fine its tiles are (6.22 Source.calculateTileZoom): camera.ts puts its own round MapLibre's (holdDetail). */
export const tiledSourceOf = (map: GlMap, id: string): TiledSource | undefined => map.getSource(id) as unknown as TiledSource | undefined

/**
 * Lines of the ground's shaders, as maplibre-gl 6.22 has them in its bundle (terrain.vertex.glsl, terrain.fragment.glsl): fog.ts
 * puts the air's own in after them, and leaves shaders without them as they are. fog.test.ts finds them.
 */
export const TERRAIN = {
  vertexOut: 'out vec2 v_texture_pos;',
  vertexEnd: 'gl_Position=projectTileFor3D(a_pos3d.xy,ele-ele_delta);}',
  fragmentIn: 'in vec2 v_texture_pos;void main() {',
  fragmentEnd: 'fragColor=texture(u_texture,vec2(v_texture_pos.x,1.0-v_texture_pos.y));}',
} as const
/**
 * Lines of the sky's fragment shader, as maplibre-gl 6.22 has them in its bundle (sky.fragment.glsl): its first uniforms, and the
 * end of what it draws over the line the sky ends at. fog.ts has it draw under that line too, and leaves a shader without them
 * as it is. fog.test.ts finds them.
 */
export const SKY = {
  fragmentIn: 'uniform vec4 u_sky_color;uniform vec4 u_horizon_color;uniform vec2 u_horizon;',
  fragmentOver: '} else {fragColor=u_sky_color;}}',
} as const
