SELECT i.id, i.root_id AS rootId, i.album_id AS albumId,
            i.effective_name AS name, i.kind,
            i.size, i.mtime, i.width, i.height,
            i.orientation, i.meta_state AS metaState, i.editRevision, i.videoPosterRevision,
            i.effective_taken_at AS taken_at, i.added_seq AS addedSeq,
            (CASE WHEN i.favorite_at IS NOT NULL THEN 1 ELSE 0 END) AS favorite,
            i.rating,
            (CASE WHEN i.hidden_at IS NOT NULL THEN 1 ELSE 0 END) AS hidden,
            i.effective_camera AS camera, i.effective_lens AS lens,
            i.camera AS originalCamera, i.lens AS originalLens,
            i.camera_override AS cameraOverride,
            i.iso, i.f_number, i.exposure, i.focal,
            i.effective_gps_lat AS gps_lat, i.effective_gps_lon AS gps_lon,
            i.effective_location_name AS location_name,
            i.taken_at_override AS takenAtOverride,
            i.gps_lat_override AS gpsLatOverride,
            i.gps_lon_override AS gpsLonOverride,
            i.gps_cleared AS gpsCleared,
            i.gps_file_modified AS gpsFileModified,
            i.location_name_override AS locationNameOverride,
            i.duration, i.fps, i.codec, i.path,
            CASE WHEN v.id IS NOT NULL THEN i.live_video_id END AS liveVideoId,
            v.name AS liveVideoName,
            v.duration AS liveVideoDuration,
            v.mtime AS liveVideoMtime,
            v.size AS liveVideoSize
     FROM item_effective i
     LEFT JOIN items v ON v.id = i.live_video_id AND v.deleted_at IS NULL
     WHERE i.deleted_at IS NULL AND i.ignored_at = 0 AND i.live_photo_id IS NULL
       AND i.hidden_at IS NULL
       AND i.root_id = ?
     ORDER BY (i.effective_taken_at IS NULL), i.effective_taken_at DESC,
       i.effective_name COLLATE NOCASE
