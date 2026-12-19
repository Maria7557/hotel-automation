# Include inside the Ospio server block. The API handles /proposal/ and
# the other proxied locations. Staff navigation and password reset use hashes.
location = / {
    expires -1;
    try_files /index.html =404;
}

location ~ ^/(?:index\.html|metadata\.json|release\.json)$ {
    expires -1;
    try_files $uri =404;
}

location ~ ^/(?:privacy\.html|terms(?:-it)?\.html|favicon\.ico)$ {
    try_files $uri =404;
}

location ~ "^/_expo/static/js/web/index-[a-f0-9]{32}\.js$" {
    gzip on;
    gzip_comp_level 6;
    gzip_min_length 1024;
    gzip_vary on;
    gzip_types application/javascript;
    try_files $uri =404;
}

location ~ "^/assets/__node_modules/@expo-google-fonts/inter/[A-Za-z0-9]+/Inter_[A-Za-z0-9]+\.[a-f0-9]{32}\.ttf$" {
    try_files $uri =404;
}

# Never serve another directory, even if it has its own index.html.
location / {
    return 404;
}
