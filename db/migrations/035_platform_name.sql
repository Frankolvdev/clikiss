ALTER TABLE application_settings ADD COLUMN platform_name varchar(80) NOT NULL DEFAULT 'Clikiss'
 CHECK(length(trim(platform_name))>0 AND position(chr(10) in platform_name)=0 AND position(chr(13) in platform_name)=0);
