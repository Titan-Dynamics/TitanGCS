/**
 * What of MapLibre's own the map reaches into (map/internals.ts), found in the MapLibre the app has: an upgrade that renames
 * or takes away one fails here and not in the map. Each is looked for as the bundle has it, by what it belongs to where that
 * is plain there. The ground's shader lines (TERRAIN) are fog.test.ts's.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const bundle = readFileSync(fileURLToPath(import.meta.resolve('maplibre-gl')), 'utf8')

const internals: [string, RegExp][] = [
  // glCameraOf
  ['Map._camera', /\bthis\._camera=new \w+\(/],
  ['Camera.projectedCamera', /\bget projectedCamera\(\)\{/],
  ['ProjectedCamera.farZ', /\bfarZ:[\w.]+,projectionMatrix:/],
  ['Camera.applyStateChange(change)', /\bapplyStateChange\(\w+\)\{/],
  ['CameraViewState.nearFarZOverride', /\bnearFarZOverride:null\b/],
  ['NearFarZ { nearZ, farZ }', /\{nearZ:\w+,farZ:\w+\}=/],
  // tileManagersOf
  ['Map.style.tileManagers', /\bthis\.style\.tileManagers\b/],
  ['TileManager._updateRetainedTiles(ideal, zoom)', /\b_updateRetainedTiles\(\w+,\w+\)\{/],
  ['TileManager._updateRetainedTiles as the manager calls it', /\bthis\._updateRetainedTiles\(\w+,\w+\)/],
  ['TileManager._source', /\bthis\._source\.hasTile\b/],
  ['TileManager.used and usedForTerrain', /!this\.used&&!this\.usedForTerrain\b/],
  // groundDepthOf
  ['Map.terrain', /\bthis\.terrain=new \w+\(/],
  ['Terrain._fboDepthTexture', /\bthis\._fboDepthTexture=new \w+\(/],
  ['the depth as the ground writes it', /v_depth=gl_Position\.z\/gl_Position\.w;/],
  ['the depth as it is packed', /vec4\(256\.\*256\.\*256\.,256\.\*256\.,256\.,1\.\)/],
  // tiledSourceOf
  ['Source.calculateTileZoom as Map.setSourceTileLodParams gives it', /\bsetSourceTileLodParams\(\w+,\w+,\w+\)\{[\s\S]{0,300}?\.calculateTileZoom=/],
  ['Source.calculateTileZoom as its tile manager reads it', /\bcalculateTileZoom:this\._source\.calculateTileZoom\b/],
  // sight.ts drawInSight: what MapLibre changes itself is drawn by the method that is put in place of its own
  ['Map._update asks for its frame by triggerRepaint', /\bthis\._sourcesDirty=!0,this\.triggerRepaint\(\)/],
  // tileIdClassOf
  [
    'new OverscaledTileID(overscaledZ, wrap, z, x, y)',
    /\bconstructor\((\w+),(\w+),(\w+),(\w+),(\w+)\)\{[\s\S]{0,200}?this\.overscaledZ=\1[,;]this\.wrap=\2[,;]this\.canonical=new \w+\(\3,\+?\4,\+?\5\)[,;]this\.key=/,
  ],
  ['OverscaledTileID.scaledTo(z)', /\bscaledTo\(\w+\)\{/],
  // groundTilesOf, and what camera.ts holdGround has the ground's own tiles chosen by
  ['Map.terrain.tileManager.update(camera, world, terrain)', /\bthis\.terrain\.tileManager\.update\(this\._camera\.projectedCamera,/],
  ['TerrainTileManager.update has the heights’ own tiles chosen first, for the same camera', /\bupdate\((\w+),(\w+),(\w+)\)\{this\.tileManager\.update\(\1,\2,\3\),this\._renderableTilesKeys=\[\]/],
  ['the camera’s place as the tiles are chosen: by its center, elevation, pitch and distance', /\.worldZFromAltitude\(1,\w+\),\w+=\w+\*\w+\.worldSize,\w+=\w+\.cameraToCenterDistance\/\w+;return \w+\(\w+\.worldFromLngLat\(\w+\.lng,\w+\.lat,\w+\.elevation\),\w+\.pitch,\w+\.bearing,/],
  // drawingOf and DrawnTile
  ['Map._render(time) as a frame calls it', /\bthis\._render\(\w+\)/],
  ['Map.painter.renderToTexture made anew with the terrain', /\bthis\.painter\.renderToTexture=new \w+\(this\.painter,this\.terrain\)/],
  ['RenderToTexture.rttSize by Terrain.qualityFactor', /\bthis\.rttSize=\w+\.tileManager\.tileSize\*\w+\.qualityFactor\b/],
  ['RenderToTexture.prepareForRender and renderLayer', /\bprepareForRender\([^)]*\)\{[\s\S]*?\brenderLayer\(/],
  ['TerrainTileManager.getRenderableTiles', /\bgetRenderableTiles\(\)\{return this\._renderableTilesKeys\.map/],
  ['TileManager._inViewTiles.getAllTiles', /\bthis\._inViewTiles\.getAllTiles\(\)/],
  ['TileManager._outOfViewCache of so many', /\bthis\._outOfViewCache\.setMaxSize\(/],
  ['Tile.rttObjects', /\brttObjects\b/],
  // terrain.ts: the heights' coarser tiles, down to the fifth zoom, are asked for with every one in view
  ['TileManager._addTerrainIdealTiles', /\b_addTerrainIdealTiles\(\w+\)\{/],
]

it.each(internals)('finds %s in the MapLibre the app has', (_, pattern) => {
  expect(pattern.test(bundle)).toBe(true)
})
