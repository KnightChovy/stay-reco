import {
  hotelImportQuerySchema,
  hotelImportTemplateQuerySchema,
} from '@stayreco/shared';
import { zodDto } from '../../../common/pipes/validation';

export class HotelImportQueryDto extends zodDto(hotelImportQuerySchema) {}
export class HotelImportTemplateQueryDto extends zodDto(
  hotelImportTemplateQuerySchema,
) {}
