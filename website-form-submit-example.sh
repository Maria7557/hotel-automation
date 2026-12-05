#!/usr/bin/env bash

# Website confirmation POST captured after the enquiry.
curl --url '<CONFIRMATION_PAGE_URL>?res=sent&TnVtZXJvUHJlbm90YXppb25l=<BASE64_RESERVATION_NUMBER>' \
  -H 'accept: text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7' \
  -H 'accept-language: en-US,en;q=0.9,ru;q=0.8' \
  -H 'cache-control: max-age=0' \
  -H 'content-type: application/x-www-form-urlencoded' \
  -b '' \
  -H 'origin: <API_ORIGIN>' \
  -H 'priority: u=0, i' \
  -H 'referer: <API_ORIGIN>/' \
  -H 'sec-ch-ua: "Example Browser";v="1", "Chromium";v="1"' \
  -H 'sec-ch-ua-mobile: ?0' \
  -H 'sec-ch-ua-platform: "Example OS"' \
  -H 'sec-fetch-dest: document' \
  -H 'sec-fetch-mode: navigate' \
  -H 'sec-fetch-site: cross-site' \
  -H 'upgrade-insecure-requests: 1' \
  -H 'user-agent: Mozilla/5.0 (Example Browser)' \
  --data-raw 'NumeroPrenotazione=ReservationNumber&idsito=LegacySiteId' ;

# Multipart booking enquiry POST, keeping the captured field names and CRLF boundaries.
curl --url '<COMPANY_API_URL>' \
  -H 'accept: text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7' \
  -H 'accept-language: en-US,en;q=0.9,ru;q=0.8' \
  -H 'cache-control: max-age=0' \
  -H 'content-type: multipart/form-data; boundary=----WebKitFormBoundary7I2C7B8N5ItAMA8W' \
  -H 'origin: <FORM_WEBSITE_ORIGIN>' \
  -H 'priority: u=0, i' \
  -H 'referer: <FORM_WEBSITE_ORIGIN>/' \
  -H 'sec-ch-ua: "Example Browser";v="1", "Chromium";v="1"' \
  -H 'sec-ch-ua-mobile: ?0' \
  -H 'sec-ch-ua-platform: "Example OS"' \
  -H 'sec-fetch-dest: document' \
  -H 'sec-fetch-mode: navigate' \
  -H 'sec-fetch-site: cross-site' \
  -H 'sec-fetch-user: ?1' \
  -H 'upgrade-insecure-requests: 1' \
  -H 'user-agent: Mozilla/5.0 (Example Browser)' \
  --data-raw $'------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="oggetto_email"\r\n\r\nEnquiry for OrganisationName\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="id_sito"\r\n\r\nLegacySiteId\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="idsito"\r\n\r\nLegacySiteId\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="id_lingua"\r\n\r\n2\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="language"\r\n\r\nen\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="lang_dizionario"\r\n\r\nen\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="id_lang"\r\n\r\n2\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="captcha"\r\n\r\n0\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="REMOTE_ADDR"\r\n\r\n192.0.2.10\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="HTTP_USER_AGENT"\r\n\r\nMozilla/5.0 (Example Browser)\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="urlback"\r\n\r\n<CONFIRMATION_PAGE_URL>\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="adulti"\r\n\r\n5\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="bambini"\r\n\r\n1\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="utm_source"\r\n\r\n\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="utm_medium"\r\n\r\n\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="utm_campaign"\r\n\r\n\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="HTTP_REFERRER"\r\n\r\n<FORM_WEBSITE_ORIGIN>/\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="_ga"\r\n\r\n\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="CLIENT_ID"\r\n\r\nClientTrackingId\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="action"\r\n\r\nsend\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="hotel"\r\n\r\nOrganisationName\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="nome"\r\n\r\nClientFirstName\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="cognome"\r\n\r\nClientLastName\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="email"\r\n\r\nclient@example.test\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="telefono"\r\n\r\n02079460958\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="data_arrivo"\r\n\r\n2030-07-14\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="data_partenza"\r\n\r\n2030-07-19\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="DataArrivo"\r\n\r\n\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="DataPartenza"\r\n\r\n\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="TipoSoggiorno_1"\r\n\r\n All Inclusive\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="NumAdulti_1"\r\n\r\n2\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="NumBambini_1"\r\n\r\n1\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="EtaB1_1"\r\n\r\n4\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="EtaB2_1"\r\n\r\n\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="EtaB3_1"\r\n\r\n\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="EtaB4_1"\r\n\r\n\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="EtaB5_1"\r\n\r\n\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="EtaB6_1"\r\n\r\n\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="TipoSoggiorno_3"\r\n\r\n Half Board\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="NumAdulti_3"\r\n\r\n3\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="NumBambini_3"\r\n\r\n\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="EtaB1_3"\r\n\r\n\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="EtaB2_3"\r\n\r\n\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="EtaB3_3"\r\n\r\n\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="EtaB4_3"\r\n\r\n\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="EtaB5_3"\r\n\r\n\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="EtaB6_3"\r\n\r\n\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="messaggio"\r\n\r\nPlease include availability for the requested rooms.\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="consenso"\r\n\r\non\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W\r\nContent-Disposition: form-data; name="apbct_visible_fields"\r\n\r\nAntispamMetadata\r\n------WebKitFormBoundary7I2C7B8N5ItAMA8W--\r\n' ;
