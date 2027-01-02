-- Public course cover images. Course Studio converts uploads to 16:9 WebP before
-- sending them; keep the bucket limits aligned with the handler.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('course-thumbnails','course-thumbnails',true,5242880,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set
  public=excluded.public,
  file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;
