Optional scene backgrounds live here:
menu.png, shop.png, collection.png, squad.png,
dungeon1.png, dungeon2.png, dungeon3.png, tournament.png.
Missing files fall back to the palette gradient drawn by src/view/sceneBackground.ts.
The DUN-03 node-map scene uses the dungeon1/2/3 image matching the active run
and degrades to that dungeon's gradient when the file is absent.
