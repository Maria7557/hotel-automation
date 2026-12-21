export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const errors = {
  unauthorized: () => new AppError(401, "UNAUTHORIZED", "Authentication is required."),
  forbidden: () => new AppError(403, "FORBIDDEN", "This account does not have access to this area."),
  invalidCredentials: () => new AppError(401, "INVALID_CREDENTIALS", "Email or password is incorrect."),
  passwordResetInvalid: () => new AppError(400, "PASSWORD_RESET_INVALID", "This reset link is invalid or expired. Request a new one."),
  passwordResetUnavailable: () => new AppError(503, "PASSWORD_RESET_UNAVAILABLE", "Password reset is temporarily unavailable. Please try again later."),
  passwordResetAccountUnavailable: () => new AppError(404, "PASSWORD_RESET_ACCOUNT_UNAVAILABLE", "This account cannot be reset here."),
  adminPasswordIncorrect: () => new AppError(403, "ADMIN_PASSWORD_INCORRECT", "The administrator password is incorrect."),
  socialTokenInvalid: () =>
    new AppError(401, "SOCIAL_TOKEN_INVALID", "The identity token is invalid or expired."),
  socialEmailUnverified: () =>
    new AppError(401, "SOCIAL_EMAIL_UNVERIFIED", "A verified email address is required."),
  socialAccountConflict: () =>
    new AppError(409, "SOCIAL_ACCOUNT_CONFLICT", "This sign-in identity cannot be linked to the account."),
  socialProviderUnavailable: (provider: string) =>
    new AppError(502, "SOCIAL_PROVIDER_UNAVAILABLE", `${provider} identity verification is unavailable.`),
  emailInUse: () => new AppError(409, "EMAIL_IN_USE", "An account with this email already exists."),
  hotelExists: () => new AppError(409, "HOTEL_EXISTS", "This account already belongs to a hotel."),
  hotelNotFound: () => new AppError(404, "HOTEL_NOT_FOUND", "Hotel profile was not found."),
  roomNotFound: () => new AppError(404, "ROOM_NOT_FOUND", "Room was not found."),
  roomNumberConflict: () => new AppError(409, "ROOM_NUMBER_CONFLICT", "A room number is already assigned to another category at this hotel."),
  roomImportHotelMismatch: () => new AppError(409, "ROOM_IMPORT_HOTEL_MISMATCH", "The import hotel name does not match your current hotel."),
  roomImportConflict: () => new AppError(409, "ROOM_IMPORT_CONFLICT", "A category name or room number in this import already exists."),
  inquiryNotFound: () => new AppError(404, "INQUIRY_NOT_FOUND", "Request was not found or is not waiting for a payment link."),
  requestDeletionChanged: () => new AppError(409, "REQUEST_DELETION_CHANGED", "The matching requests changed. Review the matches again."),
  inquiryDeliveryInProgress: () => new AppError(409, "INQUIRY_DELIVERY_IN_PROGRESS", "A message is being sent for this request. Try again once it finishes."),
  inquiryPhoneAlreadyConfirmed: () => new AppError(409, "INQUIRY_PHONE_ALREADY_CONFIRMED", "This request already has a confirmed phone number. Refresh the request."),
  bookingUnavailable: () => new AppError(404, "BOOKING_UNAVAILABLE", "Choose an active offer or confirm the guest’s selected stay."),
  bookingCancellationUnavailable: () => new AppError(404, "BOOKING_CANCELLATION_UNAVAILABLE", "Only confirmed bookings can be cancelled."),
  ratePeriodNotFound: () => new AppError(404, "RATE_PERIOD_NOT_FOUND", "Rate period was not found."),
  rateOverlap: (details?: unknown) =>
    new AppError(409, "RATE_PERIOD_OVERLAP", "This room already has a rate for this board and plan during part of this period.", details),
  invalidRateRange: () =>
    new AppError(422, "INVALID_RATE_RANGE", "The inclusive end date must be on or after the start date."),
  invalidRateOccupancy: () =>
    new AppError(422, "INVALID_RATE_OCCUPANCY", "Included guests exceed the room capacity."),
  invalidRoomCapacity: () =>
    new AppError(422, "INVALID_ROOM_CAPACITY", "Room capacity values are inconsistent."),
  roomCapacityExceeded: () =>
    new AppError(422, "ROOM_CAPACITY_EXCEEDED", "The requested occupancy does not fit this room."),
  publicHotelNotFound: () => new AppError(404, "PUBLIC_HOTEL_NOT_FOUND", "Public hotel form was not found."),
  originNotAllowed: () => new AppError(403, "ORIGIN_NOT_ALLOWED", "This website is not allowed to submit inquiries."),
  idempotencyKeyRequired: () =>
    new AppError(400, "IDEMPOTENCY_KEY_REQUIRED", "A valid Idempotency-Key header is required."),
  idempotencyConflict: () => new AppError(409, "IDEMPOTENCY_CONFLICT", "This confirmation key was already used for different details."),
  offerNotFound: () => new AppError(404, "OFFER_NOT_FOUND", "Offer was not found."),
  offerExpired: () => new AppError(410, "OFFER_EXPIRED", "This offer has expired."),
  offersChanged: () => new AppError(409, "OFFERS_CHANGED", "These offers have changed. Refresh the reservation before editing."),
  offerLimit: () => new AppError(409, "OFFER_LIMIT", "A reservation can have up to 10 offers."),
  offerReactivationDeadlineChanged: () => new AppError(409, "OFFER_DEADLINE_CHANGED", "The offer deadline changed. Reopen this dialog to review the new deadline."),
  publicOfferChanged: () => new AppError(409, "OFFER_UPDATED", "This offer has changed. Reopen the link to review the latest offer."),
  reservationAccepted: () => new AppError(409, "RESERVATION_ACCEPTED", "An offer has already been accepted for this reservation."),
  paymentStarted: () => new AppError(409, "PAYMENT_ALREADY_STARTED", "Payment has already started for this reservation."),
  offerStayUnavailable: () => new AppError(409, "OFFER_STAY_UNAVAILABLE", "These dates are no longer available. Choose another option or contact the hotel."),
  offerContactRequired: () => new AppError(422, "OFFER_CONTACT_REQUIRED", "Add an email or WhatsApp number to the request before sending offers."),
  offerBoardRequired: () => new AppError(422, "OFFER_BOARD_REQUIRED", "The request needs a board basis before offers can be sent."),
  weeklyStayRequired: () => new AppError(422, "WEEKLY_STAY_REQUIRED", "Choose a stay of 7, 14, 21 nights or another multiple of 7."),
  offerRateUnavailable: (details?: unknown) => new AppError(422, "OFFER_RATE_UNAVAILABLE", "No complete rate matches this room, stay, guests and board. Adjust the offer or add the missing rates in Settings.", details),
  offerExtraUnavailable: () => new AppError(422, "OFFER_EXTRA_UNAVAILABLE", "One of the selected extras is no longer available. Refresh the offer settings."),
  offerPriceChanged: () => new AppError(409, "OFFER_PRICE_CHANGED", "The rates or extras changed. Review the recalculated price before sending."),
  offerRevoked: () => new AppError(410, "OFFER_REVOKED", "This offer has been revoked."),
  invalidOfferOption: () =>
    new AppError(422, "INVALID_OFFER_OPTION", "The selected offer option is invalid."),
  configRequired: (provider: string) =>
    new AppError(503, "CONFIG_REQUIRED", `${provider} configuration is required.`),
  oauthStateInvalid: () =>
    new AppError(409, "OAUTH_STATE_INVALID", "OAuth state is invalid, expired, or already used."),
  providerConnectionFailed: (provider: string) =>
    new AppError(502, "PROVIDER_CONNECTION_FAILED", `${provider} connection could not be completed.`),
};
