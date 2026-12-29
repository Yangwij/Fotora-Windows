-- Separate counts so SQLite can keep just four candidates while sorting.
SELECT a.id, a.root_id rootId, a.parent_id parentId, a.path, a.name, a.depth,
       a.sort_order sortOrder, a.kind, a.cover_item_id custom,
  CASE WHEN a.kind='unfiled' THEN
    (SELECT count(*) FROM items i
        WHERE i.album_id=a.id AND NOT EXISTS (SELECT 1 FROM item_albums WHERE item_id=i.id)
          AND i.deleted_at IS NULL AND i.ignored_at=0 AND i.live_photo_id IS NULL AND i.hidden_at IS NULL)
  ELSE
    (SELECT count(*) FROM item_albums m JOIN items i ON i.id=m.item_id
        WHERE m.album_id=a.id
          AND i.deleted_at IS NULL AND i.ignored_at=0 AND i.live_photo_id IS NULL AND i.hidden_at IS NULL)
  END AS count,
  CASE WHEN a.kind='unfiled' THEN
    (SELECT json_group_array(id) FROM (
        SELECT i.id, i.id=a.cover_item_id AS preferred FROM items i
        LEFT JOIN item_metadata_overrides o ON o.item_id=i.id
        WHERE i.album_id=a.id AND NOT EXISTS (SELECT 1 FROM item_albums WHERE item_id=i.id)
          AND i.deleted_at IS NULL AND i.ignored_at=0 AND i.live_photo_id IS NULL AND i.hidden_at IS NULL
        ORDER BY preferred DESC, coalesce(o.taken_at_override,i.taken_at) DESC,
                 coalesce(o.name_override,i.name), i.id LIMIT 4))
  ELSE
    (SELECT json_group_array(id) FROM (
        SELECT i.id, i.id=a.cover_item_id AS preferred FROM item_albums m JOIN items i ON i.id=m.item_id
        LEFT JOIN item_metadata_overrides o ON o.item_id=i.id
        WHERE m.album_id=a.id
          AND i.deleted_at IS NULL AND i.ignored_at=0 AND i.live_photo_id IS NULL AND i.hidden_at IS NULL
        ORDER BY preferred DESC, coalesce(o.taken_at_override,i.taken_at) DESC,
                 coalesce(o.name_override,i.name), i.id LIMIT 4))
  END AS coverList
FROM albums a WHERE a.root_id=? AND a.hidden_at IS NULL
ORDER BY a.depth, a.sort_order IS NULL, a.sort_order, a.sort_key
