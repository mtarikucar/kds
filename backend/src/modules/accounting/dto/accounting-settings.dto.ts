import {
  IsBoolean,
  IsOptional,
  IsString,
  IsInt,
  Matches,
  Min,
  IsIn,
} from "class-validator";
import { ApiPropertyOptional } from "@nestjs/swagger";
import {
  EmptyStringToNumber,
  EmptyStringToUndefined,
  StringToBoolean,
} from "../../../common/dto/transforms";
import { IsCountryTaxId } from "../../../common/country/tax-id.validator";

export class UpdateAccountingSettingsDto {
  @ApiPropertyOptional()
  @StringToBoolean()
  @IsBoolean()
  @IsOptional()
  autoGenerateInvoice?: boolean;

  @ApiPropertyOptional() @IsString() @IsOptional() companyName?: string;
  // A7: same country-scoped shape rule as CreateSalesInvoiceDto.customerTaxId
  // — a malformed seller tax id would ride the sellerTaxId snapshot into
  // every issued document and only surface as a GİB rejection after sync.
  // EmptyStringToUndefined lets a form clear the field ("" → skip validation).
  @ApiPropertyOptional({
    description:
      "Country-scoped tax identifier — see CountryProfile.taxIdRules (TR: VKN/TCKN, UZ: STIR/PINFL)",
  })
  @EmptyStringToUndefined()
  @IsString()
  @IsOptional()
  @IsCountryTaxId()
  companyTaxId?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() companyTaxOffice?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() companyAddress?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() companyPhone?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() companyEmail?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  @IsIn(["NONE", "PARASUT", "LOGO", "FORIBA", "NILVERA", "NES"])
  provider?: string;
  @ApiPropertyOptional()
  @StringToBoolean()
  @IsBoolean()
  @IsOptional()
  autoSync?: boolean;

  // SECRET fields carry @EmptyStringToUndefined: "" means "unchanged", never
  // "clear". The FE already skips empty secrets, but any non-UI client
  // (Swagger try-it-out, ops script round-tripping the settings object) would
  // otherwise silently overwrite the stored encrypted credential with "" —
  // and sanitize() never returns it, so it would be unrecoverable.
  @ApiPropertyOptional() @IsString() @IsOptional() parasutCompanyId?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() parasutClientId?: string;
  @ApiPropertyOptional()
  @EmptyStringToUndefined()
  @IsString()
  @IsOptional()
  parasutClientSecret?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() parasutUsername?: string;
  @ApiPropertyOptional()
  @EmptyStringToUndefined()
  @IsString()
  @IsOptional()
  parasutPassword?: string;

  @ApiPropertyOptional() @IsString() @IsOptional() logoApiUrl?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() logoUsername?: string;
  @ApiPropertyOptional()
  @EmptyStringToUndefined()
  @IsString()
  @IsOptional()
  logoPassword?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() logoFirmNumber?: string;

  @ApiPropertyOptional() @IsString() @IsOptional() foribaApiUrl?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() foribaUsername?: string;
  @ApiPropertyOptional()
  @EmptyStringToUndefined()
  @IsString()
  @IsOptional()
  foribaPassword?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() foribaServiceType?: string;

  // Nilvera: statik "Persisted Access Token" modeli — kullanıcı adı/şifre yok,
  // panelden üretilen API anahtarı + tenant'ın panelinden teyit edilen apiUrl.
  // apiUrl https-zorunlu ve nilvera.com host'una kilitli: baseURL her isteğe
  // Bearer anahtar + fatura içeriği taşır — serbest bir URL, anahtar
  // sızdırma/SSRF hedefi olurdu. Bilinçli olarak EmptyStringToUndefined YOK:
  // "" gönderimi sessiz silme yerine net bir 400 doğrulama hatası üretir
  // (boş bırakılan adres alanı gönderilmez; adapter o zaman Nilvera'nın canlı
  // host'u api.nilvera.com'u kullanır; sağlayıcıyı kapatmak için provider=NONE).
  @ApiPropertyOptional({
    description: "Nilvera API host (https, *.nilvera.com)",
  })
  @IsString()
  @IsOptional()
  @Matches(/^https:\/\/([a-z0-9-]+\.)*nilvera\.com(\/|$)/i, {
    message: "nilveraApiUrl must be an https URL on the nilvera.com domain",
  })
  nilveraApiUrl?: string;
  @ApiPropertyOptional()
  @EmptyStringToUndefined()
  @IsString()
  @IsOptional()
  nilveraApiKey?: string;

  // NES Bilgi: Nilvera ile aynı statik API-anahtarı modeli. apiUrl https ve
  // nes.com.tr host'una kilitli (anahtar sızdırma/SSRF koruması); boşsa
  // adapter canlı host api.nes.com.tr'yi kullanır.
  @ApiPropertyOptional({
    description: "NES API host (https, *.nes.com.tr)",
  })
  @IsString()
  @IsOptional()
  @Matches(/^https:\/\/([a-z0-9-]+\.)*nes\.com\.tr(\/|$)/i, {
    message: "nesApiUrl must be an https URL on the nes.com.tr domain",
  })
  nesApiUrl?: string;
  @ApiPropertyOptional()
  @EmptyStringToUndefined()
  @IsString()
  @IsOptional()
  nesApiKey?: string;

  @ApiPropertyOptional() @IsString() @IsOptional() invoicePrefix?: string;
  @ApiPropertyOptional()
  @EmptyStringToNumber()
  @IsInt()
  @Min(1)
  @IsOptional()
  nextInvoiceNumber?: number;
  @ApiPropertyOptional()
  @EmptyStringToNumber()
  @IsInt()
  @Min(0)
  @IsOptional()
  defaultPaymentTermDays?: number;
}
