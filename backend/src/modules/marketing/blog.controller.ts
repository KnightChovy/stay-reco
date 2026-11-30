import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  blogPostResponseSchema,
  blogPostSummaryResponseSchema,
} from '@stayreco/shared';
import { Public } from '../../common/decorators/public.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import {
  ApiData,
  ApiErrors,
  ApiPage,
} from '../../common/swagger/api-docs.decorators';
import { BlogService } from './blog.service';
import { BlogListQueryDto } from './dto/blog.dto';

/** The StayReco blog: articles hotels wrote, their owner approved and they put on the blog. Public. */
@ApiTags('blog')
@Controller('blog')
export class BlogController {
  constructor(private readonly blog: BlogService) {}

  @ApiOperation({
    summary: 'Blog articles',
    description:
      'Public. Newest first. Only `BLOG` pieces put on the blog, of hotels on sale. `search` looks in the title, the text and the hotel name; `city` and `hotelId` filter. `meta.cities` lists the cities with articles and how many, counted without `city`, for the tabs.',
  })
  @Public()
  @ApiPage(blogPostSummaryResponseSchema)
  @Get('posts')
  list(@Query() query: BlogListQueryDto) {
    return this.blog.list(query);
  }

  @ApiOperation({
    summary: 'One blog article',
    description:
      'Public. By its slug, or its id so older links still open. Anything not on the blog answers `CONTENT_NOT_FOUND`, without saying whether it exists. `related` holds up to 3 other articles of the same city.',
  })
  @Public()
  @ApiData(blogPostResponseSchema)
  @ApiErrors(ErrorCode.CONTENT_NOT_FOUND)
  @Get('posts/:slug')
  findOne(@Param('slug') slug: string) {
    return this.blog.findOne(slug);
  }
}
