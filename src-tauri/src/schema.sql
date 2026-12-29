CREATE TABLE roots (
      id        INTEGER PRIMARY KEY,
      path      TEXT UNIQUE NOT NULL,
      name      TEXT NOT NULL,
      added_at  INTEGER NOT NULL,
      snapshot_at INTEGER,
      import_id TEXT
    );
CREATE TABLE meta (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
CREATE TABLE albums (
      id         INTEGER PRIMARY KEY,
      root_id    INTEGER NOT NULL,
      parent_id  INTEGER,
      path       TEXT UNIQUE NOT NULL,
      name       TEXT NOT NULL,
      depth      INTEGER NOT NULL,
      sort_key   TEXT NOT NULL,
      sort_order INTEGER,
      hidden_at  INTEGER,
      cover_item_id INTEGER,
      kind       TEXT,
      source_path TEXT
    );
CREATE TABLE items (
      id          INTEGER PRIMARY KEY,
      root_id     INTEGER NOT NULL,
      /* 物理目录映射缓存。项目的真实归属始终是图库，不是这个相簿。 */
      album_id    INTEGER NOT NULL,
      album_hidden_at INTEGER,
      path        TEXT UNIQUE NOT NULL,
      name        TEXT NOT NULL,
      kind        TEXT NOT NULL,
      size        INTEGER NOT NULL,
      mtime       INTEGER NOT NULL,
      width       INTEGER,
      height      INTEGER,
      taken_at    INTEGER,
      camera      TEXT,
      lens        TEXT,
      iso         INTEGER,
      f_number    REAL,
      exposure    REAL,
      focal       REAL,
      gps_lat     REAL,
      gps_lon     REAL,
      orientation INTEGER,
      duration    REAL,
      fps         REAL,
      codec       TEXT,
      deleted_at  INTEGER,
      deleted_from TEXT,
      added_seq   INTEGER,
      favorite_at INTEGER,
      rating      INTEGER NOT NULL DEFAULT 0,
      hidden_at   INTEGER,
      ignored_at  INTEGER NOT NULL DEFAULT 0,
      restore_library_only INTEGER NOT NULL DEFAULT 0,
      meta_state  TEXT NOT NULL DEFAULT 'pending',
      content_id  TEXT,
      live_video_id INTEGER,
      live_photo_id INTEGER
    );
CREATE TABLE item_albums (
      item_id    INTEGER NOT NULL,
      album_id   INTEGER NOT NULL,
      added_seq  INTEGER NOT NULL,
      added_at   INTEGER NOT NULL,
      PRIMARY KEY (item_id, album_id)
    );
CREATE TABLE item_metadata_overrides (
      item_id                  INTEGER PRIMARY KEY,
      taken_at_override        INTEGER,
      gps_lat_override         REAL,
      gps_lon_override         REAL,
      gps_cleared              INTEGER NOT NULL DEFAULT 0,
      disk_gps_lat_before      REAL,
      disk_gps_lon_before      REAL,
      gps_file_modified        INTEGER NOT NULL DEFAULT 0,
      location_name_override   TEXT,
      camera_override          TEXT,
      name_override            TEXT,
      updated_at               INTEGER NOT NULL
    );
CREATE TABLE item_edits (
      item_id      INTEGER PRIMARY KEY,
      recipe_json  TEXT NOT NULL,
      revision     INTEGER NOT NULL,
      updated_at   INTEGER NOT NULL
    );
CREATE INDEX idx_item_edits_updated
      ON item_edits(updated_at);
CREATE TABLE video_posters (
      item_id      INTEGER PRIMARY KEY,
      frame_time   REAL NOT NULL,
      recipe_json  TEXT NOT NULL,
      revision     INTEGER NOT NULL,
      updated_at   INTEGER NOT NULL
    );
CREATE INDEX idx_video_posters_updated
      ON video_posters(updated_at);
CREATE TABLE photo_wall_crops (
      item_id      INTEGER PRIMARY KEY,
      crop_x       REAL NOT NULL,
      crop_y       REAL NOT NULL,
      crop_size    REAL NOT NULL,
      updated_at   INTEGER NOT NULL
    );
CREATE TABLE masonry_wall_crops (
      item_id      INTEGER PRIMARY KEY,
      ratio_key    TEXT NOT NULL,
      updated_at   INTEGER NOT NULL
    );
CREATE TABLE filmroll_wall_crops (
      item_id      INTEGER PRIMARY KEY,
      ratio_key    TEXT NOT NULL,
      updated_at   INTEGER NOT NULL
    );
CREATE TABLE mosaic_wall_crops (
      item_id      INTEGER PRIMARY KEY,
      ratio_key    TEXT NOT NULL,
      updated_at   INTEGER NOT NULL
    );
CREATE INDEX idx_items_album ON items(album_id);
CREATE INDEX idx_items_root  ON items(root_id);
CREATE INDEX idx_albums_root ON albums(root_id);
CREATE TABLE trashed_albums (
      id            INTEGER PRIMARY KEY,
      root_id       INTEGER NOT NULL,
      original_path TEXT NOT NULL,
      trash_path    TEXT UNIQUE NOT NULL,
      name          TEXT NOT NULL,
      kind          TEXT,
      sort_order    INTEGER,
      item_count    INTEGER NOT NULL DEFAULT 0,
      cover_paths   TEXT,
      album_id      INTEGER,
      deleted_at    INTEGER NOT NULL
    );
CREATE INDEX idx_trashed_albums_root ON trashed_albums(root_id);
CREATE INDEX idx_item_albums_album ON item_albums(album_id, added_seq);
CREATE INDEX idx_item_albums_item ON item_albums(item_id);
CREATE TABLE directory_snapshots (
      root_id   INTEGER NOT NULL,
      path      TEXT NOT NULL,
      status    TEXT NOT NULL,
      album_id  INTEGER,
      seen_at   INTEGER NOT NULL,
      PRIMARY KEY (root_id, path)
    );
CREATE INDEX idx_directory_snapshots_status
      ON directory_snapshots(root_id, status);
CREATE INDEX idx_items_live_video ON items(live_video_id);
CREATE INDEX idx_items_live_photo ON items(live_photo_id);
CREATE INDEX idx_items_favorite ON items(favorite_at);
CREATE INDEX idx_items_rating ON items(rating);
CREATE INDEX idx_items_hidden ON items(hidden_at);
CREATE INDEX idx_items_added ON items(added_seq);
CREATE VIEW item_effective AS
      SELECT i.*,
        COALESCE(o.taken_at_override, i.taken_at) AS effective_taken_at,
        CASE WHEN o.gps_cleared = 1 THEN NULL
          ELSE COALESCE(o.gps_lat_override, i.gps_lat) END AS effective_gps_lat,
        CASE WHEN o.gps_cleared = 1 THEN NULL
          ELSE COALESCE(o.gps_lon_override, i.gps_lon) END AS effective_gps_lon,
        COALESCE(o.location_name_override, '') AS effective_location_name,
        CASE o.camera_override
          WHEN 'sony-a7m4' THEN 'Sony A7 IV'
          WHEN 'sony-a7m5' THEN 'Sony A7 IV'
          WHEN 'ricoh-gr-iii' THEN 'RICOH GR III'
          WHEN 'fujifilm-x-t5' THEN 'FUJIFILM X-T5'
          WHEN 'nikon-z5-ii' THEN 'Nikon Z5 II'
          ELSE i.camera
        END AS effective_camera,
        CASE o.camera_override
          WHEN 'sony-a7m4' THEN 'FE 24-105mm F4 G OSS'
          WHEN 'sony-a7m5' THEN 'FE 24-105mm F4 G OSS'
          WHEN 'ricoh-gr-iii' THEN '18.3mm F2.8'
          WHEN 'fujifilm-x-t5' THEN 'XF16-80mmF4 R OIS WR'
          WHEN 'nikon-z5-ii' THEN 'NIKKOR Z 24-120mm f/4 S'
          ELSE i.lens
        END AS effective_lens,
        COALESCE(o.name_override, i.name) AS effective_name,
        o.taken_at_override,
        o.gps_lat_override,
        o.gps_lon_override,
        o.gps_cleared,
        o.gps_file_modified,
        o.location_name_override,
        o.camera_override,
        o.name_override,
        e.updated_at AS editRevision,
        vp.revision AS videoPosterRevision
      FROM items i
      LEFT JOIN item_metadata_overrides o ON o.item_id = i.id
      LEFT JOIN item_edits e ON e.item_id = i.id
      LEFT JOIN video_posters vp ON vp.item_id = i.id;