# Website form submit request

This guide covers the captured multipart enquiry POST to Ospio. The command at the bottom keeps all 50 captured multipart fields in their original order and uses generic organisation and guest values.

## Who fills the form values

**On the live website**, the guest enters their name, contact details, stay dates, room choices, child ages, note and consent. The website submits those values under the field names listed below. The website developer sets the company endpoint and supplies the hidden values, including the organisation name and `urlback`. The browser supplies the `Origin` header.

**For a cURL test**, the sample guest, organisation, stay and room values are already filled in below. The three URL placeholders are the only values to replace to send this sample as written. The tables show the exact values already in the request and what supplies them on the website.

## Set the destination and website

| Replace | Use | Example |
| --- | --- | --- |
| `<COMPANY_API_URL>` | The full company endpoint from **Settings → Website form → Copy API URL**. Its path is `/v1/public/hotels/:publicKey/inquiries`. | `https://api.example.test/v1/public/hotels/11111111-1111-4111-8111-111111111111/inquiries` |
| `<FORM_WEBSITE_ORIGIN>` | The scheme, hostname, and port, if present, of the website containing the form. Save the exact origin in **Allowed websites**. Include only the origin, leaving out the page path and trailing slash. | `https://hotel.example` |
| `<CONFIRMATION_PAGE_URL>` | The full page URL to send in `urlback`. Its origin must match `<FORM_WEBSITE_ORIGIN>` for the captured browser-style submission. | `https://hotel.example/en/rooms/` |

The public key in the company URL selects the Ospio company. The `hotel`, `id_sito` and `idsito` fields do not select it. For cURL, set the `origin` header explicitly. Replace each occurrence of `<FORM_WEBSITE_ORIGIN>` in the command, including the referrer fields. Save separate allowed origins if both the bare and `www` versions of the website host the form.

## Guest and website values in the example

| Field | Value already in the cURL | Where the live value comes from |
| --- | --- | --- |
| `nome` | `ClientFirstName` | The guest’s required first name. |
| `cognome` | `ClientLastName` | The guest’s required last name. |
| `email` | `client@example.test` | The guest’s required email address. |
| `telefono` | `02079460958` | The guest’s phone number. Include the country code for international guests. Ospio interprets local numbers using the hotel’s country and checks whether the resulting number is registered on WhatsApp. |
| `data_arrivo` | `2030-07-14` | The guest’s required check-in date in `YYYY-MM-DD` format. |
| `data_partenza` | `2030-07-19` | The guest’s required check-out date in `YYYY-MM-DD` format, later than check-in. The capitalised `DataArrivo` and `DataPartenza` fields can stay blank when the lowercase fields are populated. |
| `consenso` | `on` | The guest’s consent checkbox. Send `on` when the guest gives consent. |
| `language`, `lang_dizionario` | `en` in both fields | The language selected on the form or set by the website. Ospio defaults to Italian when neither field supplies a supported language. |
| `messaggio` | `Please include availability for the requested rooms.` | An optional guest note, up to 2,000 characters. |
| `hotel` | `OrganisationName` | The organisation name set by the website. |
| `oggetto_email` | `Enquiry for OrganisationName` | The enquiry subject set by the website. |
| `id_sito`, `idsito` | `LegacySiteId` in both fields | The site ID supplied by the existing form, if it uses one. Otherwise, both fields can be blank. |
| `urlback` | `<CONFIRMATION_PAGE_URL>` | The full page URL configured by the website developer on the same origin as the form. |
| `REMOTE_ADDR`, `CLIENT_ID`, `apbct_visible_fields` and similar fields | Generic or empty values | Optional metadata supplied by the existing form or its scripts. The example retains these field names to match the capture. |

### Rooms and children

The guest chooses the meal plan, adult count, child count, and children’s ages for each room. The website sends those selections with the room index as the suffix.

| Field | First room in the cURL | Optional additional room in the cURL |
| --- | --- | --- |
| Meal plan | `TipoSoggiorno_1=All Inclusive` | `TipoSoggiorno_3=Half Board` |
| Adult count | `NumAdulti_1=2` | `NumAdulti_3=3` |
| Child count | `NumBambini_1=1` | `NumBambini_3` is blank, meaning zero. |
| Children’s ages | `EtaB1_1=4`; the remaining age fields are blank. | The age fields are blank. |

- Include at least one room. Up to five additional rooms are optional. The example uses indices `1` and `3` to show that room indices can skip numbers.
- For each room `N`, send `TipoSoggiorno_N` and `NumAdulti_N`. The adult count must be between 1 and 50.
- Use `NumBambini_N` for the child count. It accepts 0 to 20, and a blank count means zero. For each child, supply an age from 0 to 17 in `EtaB1_N`, `EtaB2_N` and subsequent fields. Number the ages in order, starting at 1.
- For a single room, remove each complete multipart part for fields ending in `_3`. For the first room shown here, set the legacy totals to `adulti=2` and `bambini=1`. Ospio reads the occupancy from the room fields.
- Ospio maps website meal-plan labels to its pricing codes, including Half Board to `HB` and All Inclusive to `FB`. It saves enquiries with multiple rooms, a guest note or an unsupported meal plan for staff review.

## Prepare and send the cURL

1. Copy the enquiry command below into Bash or Zsh and replace the three URL placeholders. The sample values are complete for a test of the captured form shape. To test a different case, edit the field values in the raw body using the tables above.
2. Keep the `--data-raw $'…'` quoting and literal `\r\n` sequences. Keep the same multipart boundary in the `content-type` header, every body delimiter, and the final closing delimiter.
3. Inside the raw body, escape an apostrophe in a field value as `\'` and a backslash as `\\`. Leave the field names, body headers, and blank lines around each value intact.
4. Send text fields only. Keep the complete body within 32 KiB and include each mapped field name only once, including each indexed room and age field.
5. Before running the command, check that the destination is your company URL, the `origin` header exactly matches an allowed website, and `urlback` contains the full URL on that website.

## Copyable enquiry command

```bash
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
```
