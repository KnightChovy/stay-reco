import { blogListQuerySchema } from '@stayreco/shared';
import { zodDto } from '../../../common/pipes/validation';

export class BlogListQueryDto extends zodDto(blogListQuerySchema) {}
