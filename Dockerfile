FROM php:8.3-apache

RUN a2enmod rewrite headers \
    && docker-php-ext-install opcache \
    && sed -ri -e 's/AllowOverride None/AllowOverride All/g' /etc/apache2/apache2.conf

ENV TSJIO_STORAGE=/data/storage \
    TSJIO_SESSIONS=/data/sessions

RUN mkdir -p /data/storage /data/sessions \
    && chown -R www-data:www-data /data/storage /data/sessions

WORKDIR /var/www/html
COPY --chown=www-data:www-data . /var/www/html

RUN rm -rf /var/www/html/.git /var/www/html/tests /var/www/html/deploy

EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD php -r 'exit(@file_get_contents("http://127.0.0.1/app/channels.php") !== false ? 0 : 1);'
