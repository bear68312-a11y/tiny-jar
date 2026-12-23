self.__VERSION__ = "7f00ed4c9d39";
self.__PRECACHE__ = ["./","./index.html","./styles.css","./manifest.webmanifest","./icons/apple-touch-icon.png","./icons/icon-192.png","./icons/icon-512.png","./src/game/achievements.js","./src/game/core.js","./src/game/diorama.js","./src/game/migrateModel.js","./src/game/models.js","./src/game/processing.js","./src/game/rewards.js","./src/game/tutorial.js","./src/game/value.js","./src/main.js","./src/platform/ads.config.js","./src/platform/ads.js","./src/platform/data.js","./src/platform/notify.js","./src/platform/save.js","./src/platform/supply.js","./src/render/actors.js","./src/render/archetypes/creatures.js","./src/render/archetypes/critters2.js","./src/render/archetypes/flora.js","./src/render/archetypes/ground.js","./src/render/archetypes/plant.js","./src/render/background.js","./src/render/civ.js","./src/render/closeup/animals.js","./src/render/closeup/common.js","./src/render/closeup/flora.js","./src/render/closeup/index.js","./src/render/closeup/insects.js","./src/render/closeup/people.js","./src/render/closeup/structures.js","./src/render/diorama.js","./src/render/dither.js","./src/render/drops.js","./src/render/gallery.js","./src/render/icons.js","./src/render/ink.js","./src/render/jar.js","./src/render/layout.js","./src/render/models.js","./src/render/nest.js","./src/render/palette.js","./src/render/people.js","./src/render/renderer.js","./src/render/sprites.js","./src/render/terrain.js","./src/render/wild/index.js","./src/sim/behaviors.js","./src/sim/civ.js","./src/sim/clock.js","./src/sim/conditions.js","./src/sim/db.js","./src/sim/index.js","./src/sim/jobs.js","./src/sim/needs.js","./src/sim/nest.js","./src/sim/offline.js","./src/sim/people.js","./src/sim/rng.js","./src/sim/step.js","./src/sim/wild.js","./src/sim/workshop.js","./src/sim/world.js","./src/ui/backup.js","./src/ui/confirm.js","./src/ui/held.js","./src/ui/models.js","./src/ui/panels.js","./src/ui/share.js","./src/ui/tray.js","./src/ui/wild.js","./src/ui/workshop.js","./src/ui/zoom.js","./data/blueprints.json","./data/civ.json","./data/elements.json","./data/events.json","./data/index.json","./data/labels.json","./data/models.json","./data/rules/animals.json","./data/rules/cycles.json","./data/rules/fungi_moss.json","./data/rules/plants.json","./data/rules/predation.json","./data/rules/soil.json","./data/rules/species2.json","./data/rules/water.json","./data/species/ant.json","./data/species/ant_nest.json","./data/species/apartment.json","./data/species/aphid.json","./data/species/bee.json","./data/species/beehive.json","./data/species/beetle.json","./data/species/bird.json","./data/species/brick_house.json","./data/species/butterfly.json","./data/species/campfire.json","./data/species/earthworm.json","./data/species/field.json","./data/species/firefly.json","./data/species/frog.json","./data/species/grass.json","./data/species/house.json","./data/species/human.json","./data/species/hut.json","./data/species/ladybug.json","./data/species/leaf_litter.json","./data/species/mosquito.json","./data/species/moss.json","./data/species/mushroom.json","./data/species/pillbug.json","./data/species/power_pole.json","./data/species/puddle.json","./data/species/snail.json","./data/species/spider.json","./data/species/stone.json","./data/species/street_lamp.json","./data/species/tree.json","./data/species/wildflower.json","./data/tags.json","./data/tutorial.json","./data/wild.json","./data/world.json","./vendor/pixelfx/LICENSE","./vendor/pixelfx/src/core/act.js","./vendor/pixelfx/src/core/actor.js","./vendor/pixelfx/src/core/chain.js","./vendor/pixelfx/src/core/color.js","./vendor/pixelfx/src/core/font.js","./vendor/pixelfx/src/core/fx.js","./vendor/pixelfx/src/core/index.js","./vendor/pixelfx/src/core/math.js","./vendor/pixelfx/src/core/painter.js","./vendor/pixelfx/src/core/particles.js","./vendor/pixelfx/src/core/poses.js","./vendor/pixelfx/src/core/rig.js","./vendor/pixelfx/src/core/scene.js","./vendor/pixelfx/src/core/shapes.js","./vendor/pixelfx/src/core/sim.js","./vendor/pixelfx/src/fx/nature/healing-bloom.js","./vendor/pixelfx/src/fx/nature/spore-burst.js","./vendor/pixelfx/src/fx/nature/_lib.js","./assets/sprites/closeup.json","./assets/sprites/closeup.png","./assets/sprites/critters.json","./assets/sprites/critters.png","./assets/sprites/garden.json","./assets/sprites/garden.png","./assets/sprites/people.json","./assets/sprites/people.png","./assets/sprites/room.json","./assets/sprites/room.png","./assets/sprites/wild.json","./assets/sprites/wild.png"];
// Service worker：讓遊戲可以離線開啟（加入主畫面後沒有網路也能玩）。
// 正式版由 tools/build.mjs 在檔案開頭注入 PRECACHE（所有檔案清單）與 VERSION（內容雜湊）；
// 開發時沒有注入，就只做「先用快取、背景更新」。

const VERSION = self.__VERSION__ || "dev";
const PRECACHE = self.__PRECACHE__ || [];
const CACHE = `tinyjar-${VERSION}`;

self.addEventListener("install", (e) => {
  // cache: "reload"：略過瀏覽器的 HTTP 快取，確保整包都是這一版的檔案（GitHub Pages 會快取 10 分鐘）
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("tinyjar-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 同網域的 GET：正式版的檔案全部從「這一版」的快取拿，絕不在背景偷偷換成新檔
// （以前會邊用邊更新，更新後下次開啟可能新舊檔案混在一起，造成畫面壞掉）。
// 新版本會整包先下載好（install），接手後頁面重新載入一次，一次換成新版。
// 開發時（沒有注入清單）才用「先用快取、背景更新」。
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit && PRECACHE.length) return hit;
      const net = fetch(req).then((res) => {
        if (res.ok && !PRECACHE.length) cache.put(req, res.clone());
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
