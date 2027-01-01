-- The private bucket used for lesson media and course preview videos. The
-- upload handler ensures its limits, but production needs the bucket row first.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('course-media','course-media',false,104857600,array[
  'image/png','image/jpeg','image/webp','image/gif','application/pdf',
  'video/mp4','video/webm','video/quicktime','video/ogg','video/x-matroska'])
on conflict(id) do update set
  public=excluded.public,
  file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;
