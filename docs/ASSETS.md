# Sprite-Swap Asset Guide (V1)

All world visuals, characters, portraits, and alert bubbles are fetched by string key from the `SpriteAtlas` interface in [sprites.ts](../src/engine/sprites.ts). Replacing V1 procedural pixel art with custom/AI sprite sheets (**PixelLab**, **Retro Diffusion**, **LimeZu**, or hand-drawn PNGs) requires **zero gameplay or renderer changes**.

---

## Exact Sprite Keys & Dimensions

### Tiles (`16 × 16` px)
| Key | Description |
| --- | --- |
| `tile_wood_a`, `tile_wood_b` | Alternating warm wood plank floor tiles |
| `tile_carpet` | Cozy central office carpet tile |
| `tile_wall`, `tile_wall_base` | Upper plaster wall & lower wood wainscot |
| `tile_window`, `tile_window_base` | Top daylight window pane & window sill |
| `tile_door` | South entrance mat / door trim |

### Player (`16 × 24` px)
| Keys | Description |
| --- | --- |
| `player_down`, `player_up`, `player_left`, `player_right` | Idle standing frames |
| `player_down_walk0`, `player_down_walk1` | Front walking 2-frame loop |
| `player_up_walk0`, `player_up_walk1` | Back walking 2-frame loop |
| `player_left_walk0`, `player_left_walk1` | Left walking 2-frame loop |
| `player_right_walk0`, `player_right_walk1` | Right walking 2-frame loop |

*(If custom walk keys are omitted, the renderer gracefully falls back to the idle frame.)*

### Coworkers & Dialogue Portraits
| Sprite Key (`16 × 24`) | Portrait Key (`32 × 32`) | Character |
| --- | --- | --- |
| `npc_mara` | `portrait_mara` | Mara (HR) |
| `npc_ken` | `portrait_ken` | Ken (Accounting) |
| `npc_toby` | `portrait_toby` | Toby (Intern) |
| `npc_reyes` | `portrait_reyes` | Ms. Reyes (Manager) |

### Stations & Office Props
| Key | Dimensions | Description |
| --- | --- | --- |
| `station_it_desk` | `48 × 24` | Player IT corner desk + coffee mug |
| `station_coworker_desk` | `48 × 24` | Standard coworker workstation |
| `station_manager_desk` | `48 × 24` | Mahogany manager desk + brass lamp |
| `station_printer` | `32 × 24` | Multifunction office printer |
| `station_network_rack` | `32 × 24` | Wall-mounted router/switch rack |
| `prop_parts_shelf` | `16 × 32` | Hardware spare-parts shelf |
| `prop_paper_shelf` | `16 × 24` | Paper ream cabinet |
| `prop_bookshelf` | `32 × 24` | IT manuals bookshelf |
| `prop_water_cooler` | `16 × 24` | Office water dispenser |
| `prop_plant` | `16 × 24` | Terracotta potted plant |
| `prop_filing_cabinet` | `16 × 24` | Two-drawer filing cabinet |

### Floating Alert Bubbles (`12 × 12` px)
`alert_question` (new ticket) · `alert_exclaim` (triaged/in-progress) · `alert_urgent` (urgent) · `alert_pinned` (focused/pinned)

---

## How to Swap in a Custom PNG

```ts
import { createProceduralAtlas } from './engine/sprites';

const atlas = createProceduralAtlas();
const img = new Image();
img.src = '/assets/custom_mara_portrait.png'; // 32x32 crisp pixel PNG
img.onload = () => {
  atlas.register('portrait_mara', img);
};
```
