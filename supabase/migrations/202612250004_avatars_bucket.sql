-- Public bucket used by handleUploadAvatar, which stores public object URLs.
-- Limits match that handler. An existing bucket only has public access ensured.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('avatars','avatars',true,2097152,array['image/png','image/jpeg','image/webp','image/gif'])
on conflict(id) do update set public=true;
