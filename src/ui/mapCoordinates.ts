// FireRed region_map_layout_kanto.h uses an 8 px grid. Buildings and cave floors
// share their overworld entrance, and road segments use points along that road.
export const mapWidth = 192;
export const mapHeight = 136;
type Point = readonly [number, number];

const sections: readonly (readonly [x: number, y: number, ...locations: string[]])[] = [
  [4, 11, 'pallet_town', 'oak_lab'],
  [4, 9.5, 'route1'],
  [4, 8, 'viridian_city', 'viridian_mart', 'viridian_gym'],
  [4, 7, 'route2_south'],
  [4, 6, 'viridian_forest'],
  [4, 5, 'route2_north', 'route2_east', 'route2_gate'],
  [4, 4, 'pewter_city', 'pewter_gym'],
  [6.5, 4, 'route3'],
  [8, 3, 'route4_west'],
  [9, 3, 'mt_moon_1f', 'mt_moon_b1f', 'mt_moon_b2f', 'mt_moon_b1f_exit'],
  [10, 3, 'route4_ledge'],
  [12, 3, 'route4_east'],
  [14, 3, 'cerulean_city', 'cerulean_gym', 'bike_shop'],
  [14, 1.5, 'route24'],
  [15.5, 1, 'route25'],
  [16, 1, 'sea_cottage'],
  [14, 4.5, 'route5'],
  [14, 7, 'underground_north_south'],
  [14, 7.5, 'route6'],
  [14, 9, 'vermilion_city', 'vermilion_gym', 'ss_anne', 'pokemon_fan_club'],
  [16, 9, 'route11'],
  [15, 9, 'digletts_cave_b1f'],
  [16, 3, 'route9'],
  [18, 3, 'route10_north', 'rock_tunnel_1f', 'rock_tunnel_b1f', 'rock_tunnel_1f_middle', 'rock_tunnel_b1f_west', 'rock_tunnel_1f_south'],
  [18, 4, 'power_plant'],
  [18, 5, 'route10_south'],
  [18, 6, 'lavender_town', 'pokemon_tower', 'pokemon_tower_top', 'fuji_house'],
  [16, 6, 'route8'],
  [12, 6, 'underground_east_west'],
  [12.5, 6, 'route7'],
  [11, 6, 'celadon_city', 'celadon_gym', 'celadon_mansion', 'game_corner', 'rocket_hideout'],
  [14, 6, 'saffron_city', 'silph_co', 'saffron_gym'],
  [8.5, 6, 'route16'],
  [7, 9, 'route17'],
  [9, 12, 'route18'],
  [18, 8, 'route12_north'],
  [18, 10, 'route12_south'],
  [16.5, 11, 'route13'],
  [15, 11.5, 'route14'],
  [13.5, 12, 'route15'],
  [12, 12, 'fuchsia_city', 'fuchsia_gym', 'warden_house', 'safari_center', 'safari_east', 'safari_north', 'safari_west', 'safari_secret_house'],
  [12, 13.5, 'route19'],
  [10, 14, 'route20_east'],
  [8, 14, 'seafoam_1f_east', 'seafoam_b1f_east', 'seafoam_b2f_east', 'seafoam_b3f', 'seafoam_b4f', 'seafoam_b2f_west', 'seafoam_b1f_west', 'seafoam_1f_west'],
  [6, 14, 'route20_west'],
  [4, 14, 'cinnabar_island', 'cinnabar_gym', 'pokemon_mansion_1f', 'pokemon_mansion_2f', 'pokemon_mansion_3f', 'pokemon_mansion_1f_lower', 'pokemon_mansion_b1f'],
  [4, 12.5, 'route21'],
  [2.5, 8, 'route22'],
  [2, 6.5, 'route23_south'],
  [2, 4, 'victory_road_1f', 'victory_road_2f', 'victory_road_3f', 'victory_road_2f_boulder', 'victory_road_3f_east', 'victory_road_2f_exit'],
  [2, 3.5, 'route23_north'],
  [2, 3, 'indigo_plateau'],
];

const points = new Map<string, Point>();
for (const [gridX, gridY, ...ids] of sections) {
  // Cursor center is (36, 36) on the original 240×160 screen. Our art starts at (24, 16).
  const point: Point = [12 + 8 * gridX, 20 + 8 * gridY];
  for (const id of ids) points.set(id, point);
}

export function mapPoint(id: string): Point {
  const point = points.get(id);
  if (!point) throw new Error(`지도에 좌표가 없는 여행지: ${id}`);
  return point;
}
